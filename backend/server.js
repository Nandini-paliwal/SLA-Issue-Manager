// Node.js/Express Backend for SLA Pro: Automated Escalation System

// Load necessary modules
const express = require('express');
const mysql = require('mysql2/promise'); 
const cors = require('cors');
const cron = require('node-cron'); 

const app = express();
const port = 3001;

// --- Configuration and Initialization ---

// IMPORTANT: Update these values with your local MySQL credentials.
const DB_CONFIG = {
    host: 'localhost',
    user: 'root',     
    password: 'Mannmera@1', // <-- CHANGE THIS!
    database: 'sla_ie_db',      
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
};

const pool = mysql.createPool(DB_CONFIG);

// Middleware Setup
app.use(cors()); 
app.use(express.json()); 

// Test Database Connection and Start Automation
pool.getConnection()
    .then(connection => {
        console.log('✅ MySQL connected successfully!');
        connection.release(); 
        startSlaCronJob(); 
    })
    .catch(err => {
        console.error('❌ Database connection error. Check DB_CONFIG and MySQL status:', err.stack);
        console.log('Ensure MySQL is running and DB_CONFIG in server.js is correct.');
    });

// --- SLA AUTOMATION LOGIC (Background Worker) ---

const SLA_RULES = {
    'Critical': 1,  
    'High': 4,      
    'Medium': 8     
};

// Helper function to find the next assignee (used by Cron and Manual Escalation)
async function getNextAssignee(currentAssigneeRole) {
    if (currentAssigneeRole === 'Agent_L1') {
        return { newId: 2, newRole: 'Agent_L2' }; // Bob
    } else if (currentAssigneeRole === 'Agent_L2') {
        return { newId: 3, newRole: 'Manager' }; // Carol
    }
    return null; // Already at Manager level
}


async function runSlaCheck() {
    console.log(`--- Running SLA Check at ${new Date().toLocaleTimeString()} ---`);
    let escalatedCount = 0;

    const slaQuery = `
        SELECT 
            i.issue_id,
            i.priority,
            i.status, 
            i.assigned_to_id,
            u.user_role,
            TIMESTAMPDIFF(HOUR, 
                (
                    SELECT MAX(changed_at) 
                    FROM IssueLog 
                    WHERE issue_id = i.issue_id 
                ),
                NOW()
            ) AS hours_stuck
        FROM Issues i
        JOIN Users u ON i.assigned_to_id = u.user_id
        WHERE i.status IN ('Open', 'In Progress', 'Awaiting Info') 
            AND i.priority IN ('Critical', 'High', 'Medium');
    `;

    try {
        const [issuesToCheck] = await pool.query(slaQuery);

        for (const issue of issuesToCheck) {
            const requiredHours = SLA_RULES[issue.priority];
            
            if (issue.hours_stuck >= requiredHours) {
                
                const nextAssignee = await getNextAssignee(issue.user_role);

                if (!nextAssignee) continue;
                
                // --- Escalation Transaction (Atomicity Critical) ---
                const connection = await pool.getConnection(); 
                await connection.beginTransaction();
                try {
                    const currentStatus = issue.status; 
                    
                    // 1. Update the Issues table (re-assign the issue)
                    await connection.query(
                        'UPDATE Issues SET assigned_to_id = ? WHERE issue_id = ?', 
                        [nextAssignee.newId, issue.issue_id]
                    );

                    // 2. Log the AUTOMATED change 
                    await connection.query(
                        'INSERT INTO IssueLog (issue_id, old_status, new_status, changed_by_id) VALUES (?, ?, ?, ?)',
                        [issue.issue_id, currentStatus, currentStatus, 1] 
                    );

                    await connection.commit();
                    escalatedCount++;
                    console.log(`[ESCALATED] Issue ${issue.issue_id} (${issue.priority}) breached SLA (${requiredHours}h). Now assigned to ${nextAssignee.newRole} (ID ${nextAssignee.newId}).`);

                } catch (error) {
                    await connection.rollback(); 
                    console.error(`ERROR escalating Issue ${issue.issue_id}: Transaction failed.`, error);
                } finally {
                    connection.release();
                }
            }
        }
    } catch (error) {
        console.error('Error running SLA query:', error);
    }
    console.log(`--- SLA Check finished. ${escalatedCount} issues escalated. ---`);
}

function startSlaCronJob() {
    cron.schedule('*/1 * * * *', runSlaCheck, {
        timezone: "America/New_York" 
    });
    console.log("SLA Automation Cron Job started. Checking every minute.");
}


// --- AUTHENTICATION & USER ENDPOINTS ---

app.post('/api/login', async (req, res) => {
    const { username } = req.body; 
    
    try {
        const [rows] = await pool.query(
            'SELECT user_id, username, user_role FROM Users WHERE username = ?', 
            [username]
        );

        if (rows.length === 0) {
            return res.status(401).json({ message: 'Authentication failed. Invalid username/password.' });
        }

        res.json({
            user: rows[0],
            message: `Login successful for ${rows[0].user_role}.`
        });

    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ message: "Server error during authentication." });
    }
});


app.post('/api/register', async (req, res) => {
    const { username, email } = req.body;
    
    if (!username || !email) {
        return res.status(400).json({ message: "Username and email are required." });
    }

    try {
        const result = await pool.query(
            'INSERT INTO Users (username, email, user_role) VALUES (?, ?, ?)',
            [username, email, 'Reporter']
        );

        const [newUserRows] = await pool.query(
            'SELECT user_id, username, user_role FROM Users WHERE user_id = ?',
            [result[0].insertId]
        );

        res.status(201).json({ 
            user: newUserRows[0],
            message: `New Reporter account created successfully!` 
        });

    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
             return res.status(409).json({ message: 'Username or email already exists.' });
        }
        console.error('Registration error:', error);
        res.status(500).json({ message: "Server error during registration." });
    }
});


// --- ISSUE DATA ENDPOINTS ---

// 3. GET /api/issues: Filtered fetch logic now lives entirely on the backend
app.get('/api/issues', async (req, res) => {
    const userId = req.query.userId; 
    const userRole = req.query.userRole;

    if (!userId || !userRole) {
        return res.status(400).json({ message: "Missing authorization information." });
    }

    let filterCondition = '';
    
    if (userRole === 'Reporter') {
        filterCondition = `WHERE i.reporter_id = ${pool.escape(userId)}`;
    }

    try {
        const query = `
            SELECT 
                i.*, 
                r.username AS reporter_name, 
                a.username AS assigned_to_name,
                u_assignee.user_role AS assignee_role 
            FROM Issues i
            JOIN Users r ON i.reporter_id = r.user_id
            LEFT JOIN Users a ON i.assigned_to_id = a.user_id
            LEFT JOIN Users u_assignee ON i.assigned_to_id = u_assignee.user_id
            ${filterCondition}
            ORDER BY i.created_at DESC;
        `;
        const [rows] = await pool.query(query);
        res.json(rows); 
    } catch (error) {
        console.error('Error fetching issues:', error);
        res.status(500).json({ message: "Failed to fetch issues", error: error.message });
    }
});

// 4. GET /api/issues/:id/history (History modal data)
app.get('/api/issues/:id/history', async (req, res) => {
    const { id } = req.params;
    try {
        const query = `
            SELECT 
                l.log_id, 
                l.old_status, 
                l.new_status, 
                l.changed_at,
                u.username AS changed_by_name
            FROM IssueLog l
            JOIN Users u ON l.changed_by_id = u.user_id
            WHERE l.issue_id = ?
            ORDER BY l.changed_at DESC;
        `;
        const [rows] = await pool.query(query, [id]);
        res.json(rows); 
    } catch (error) {
        console.error(`Error fetching history for issue ${id}:`, error);
        res.status(500).json({ message: "Failed to fetch issue history." });
    }
});


// 5. PUT /api/issues/:id/status: Update status (Transaction Critical with Authorization)
app.put('/api/issues/:id/status', async (req, res) => {
    const { id } = req.params;
    const { newStatus, changedById, changedByRole } = req.body; 

    const connection = await pool.getConnection(); 
    try {
        await connection.beginTransaction(); 

        const [issueDetailsRows] = await pool.query('SELECT status, assigned_to_id FROM Issues WHERE issue_id = ?', [id]);
        if (issueDetailsRows.length === 0) {
            await connection.rollback(); 
            return res.status(404).json({ message: "Issue not found." });
        }

        const oldStatus = issueDetailsRows[0].status;
        const currentAssigneeId = issueDetailsRows[0].assigned_to_id;
        
        // --- AUTHORIZATION CHECK (The security logic) ---
        if (changedByRole === 'Reporter') {
            await connection.rollback();
            return res.status(403).json({ message: "Reporters are not authorized to change issue status." });
        }
        
        // RULE: Agent Autonomy Check (Agents cannot steal issues, Managers can)
        if (changedByRole !== 'Manager' && changedById !== currentAssigneeId) {
            await connection.rollback();
            return res.status(403).json({ message: "You can only update issues currently assigned to you." });
        }
        
        // --- END AUTHORIZATION CHECK ---

        const newAssigneeId = changedById; 

        // 2. Update the main Issues table
        const updateQuery = 'UPDATE Issues SET status = ?, assigned_to_id = ? WHERE issue_id = ?';
        await connection.query(updateQuery, [newStatus, newAssigneeId, id]); 

        // 3. Insert new record into IssueLog (Auditing)
        const logQuery = 'INSERT INTO IssueLog (issue_id, old_status, new_status, changed_by_id) VALUES (?, ?, ?, ?)';
        await connection.query(logQuery, [id, oldStatus, newStatus, newAssigneeId]);
        
        await connection.commit(); 

        // Fetch the updated issue with names and role for the frontend response
        const [updatedIssueRows] = await pool.query(`
            SELECT 
                i.*, 
                r.username AS reporter_name, 
                a.username AS assigned_to_name,
                u_assignee.user_role AS assignee_role
            FROM Issues i
            JOIN Users r ON i.reporter_id = r.user_id
            LEFT JOIN Users a ON i.assigned_to_id = a.user_id
            LEFT JOIN Users u_assignee ON i.assigned_to_id = u_assignee.user_id
            WHERE i.issue_id = ?;
        `, [id]);
        
        res.json(updatedIssueRows[0]);

    } catch (error) {
        await connection.rollback(); 
        console.error('Error in status update transaction (rolled back):', error);
        res.status(500).json({ message: error.message || "Transaction failed to update status (data integrity maintained)" });
    } finally {
        connection.release(); 
    }
});

// 6. POST /api/issues: Create a new issue 
app.post('/api/issues', async (req, res) => {
    const { title, description, reporterId, reporterRole } = req.body;
    
    if (reporterRole !== 'Reporter' || !reporterId || !title) {
        return res.status(403).json({ message: "Only authenticated Reporters can create new issues." });
    }

    const connection = await pool.getConnection();
    await connection.beginTransaction();

    try {
        // NOTE: New issues are created as UNASSIGNED (NULL) for the Manager to triage.
        const defaultAssigneeId = null; 
        
        // NOTE: Priority and Severity are set to defaults initially (Medium, Open, Minor)
        const insertQuery = `
            INSERT INTO Issues (title, description, priority, status, severity, reporter_id, assigned_to_id)
            VALUES (?, ?, 'Medium', 'Open', 'Minor', ?, ?)
        `;
        const [result] = await connection.query(insertQuery, [
            title, description, reporterId, defaultAssigneeId
        ]);

        const newIssueId = result.insertId;

        // Log the creation
        const logQuery = 'INSERT INTO IssueLog (issue_id, old_status, new_status, changed_by_id) VALUES (?, ?, ?, ?)';
        await connection.query(logQuery, [newIssueId, 'Open', 'Open', reporterId]);
        
        await connection.commit();

        // Fetch and return the new issue
        const [newIssueRows] = await pool.query(`
            SELECT i.*, r.username AS reporter_name, a.username AS assigned_to_name, u_assignee.user_role AS assignee_role 
            FROM Issues i 
            JOIN Users r ON i.reporter_id = r.user_id
            LEFT JOIN Users a ON i.assigned_to_id = a.user_id
            LEFT JOIN Users u_assignee ON i.assigned_to_id = u_assignee.user_id
            WHERE i.issue_id = ?;
        `, [newIssueId]);

        res.status(201).json(newIssueRows[0]);

    } catch (error) {
        await connection.rollback();
        console.error('Error creating new issue:', error);
        res.status(500).json({ message: "Failed to create new issue." });
    } finally {
        connection.release();
    }
});


// 7. PUT /api/issues/:id/escalate: Manual escalation 
app.put('/api/issues/:id/escalate', async (req, res) => {
    const { id } = req.params;
    const { currentAssigneeId, currentAssigneeRole } = req.body; 

    if (currentAssigneeRole === 'Reporter') {
        return res.status(403).json({ message: "Only Agents and Managers can initiate escalation." });
    }
    
    // 1. Get current assignee's role from the database
    const [issueRows] = await pool.query(`
        SELECT u.user_role AS current_role, i.assigned_to_id
        FROM Issues i 
        LEFT JOIN Users u ON i.assigned_to_id = u.user_id 
        WHERE i.issue_id = ?
    `, [id]);
    
    if (issueRows.length === 0 || !issueRows[0].assigned_to_id) {
         return res.status(400).json({ message: "Issue is unassigned or not found. Cannot escalate." });
    }
    
    // Find next assignee based on the ISSUE's current assigned role
    const nextAssignee = await getNextAssignee(issueRows[0].current_role);
    
    if (!nextAssignee) {
        return res.status(400).json({ message: "Issue is already at the highest level (Manager)." });
    }
    
    const connection = await pool.getConnection();
    await connection.beginTransaction();

    try {
        const [issueDetailsRows] = await pool.query('SELECT status FROM Issues WHERE issue_id = ?', [id]);
        const currentStatus = issueDetailsRows[0].status;

        // 1. Update the Issues table (re-assign the issue)
        await connection.query(
            'UPDATE Issues SET assigned_to_id = ? WHERE issue_id = ?', 
            [nextAssignee.newId, id]
        );

        // 2. Log the MANUAL escalation (changed by the current user)
        const logQuery = 'INSERT INTO IssueLog (issue_id, old_status, new_status, changed_by_id) VALUES (?, ?, ?, ?)';
        await connection.query(logQuery, [id, currentStatus, currentStatus, currentAssigneeId]);

        await connection.commit();

        const [updatedIssueRows] = await pool.query(`
            SELECT i.*, r.username AS reporter_name, a.username AS assigned_to_name, u_assignee.user_role AS assignee_role 
            FROM Issues i 
            JOIN Users r ON i.reporter_id = r.user_id
            LEFT JOIN Users a ON i.assigned_to_id = a.user_id
            LEFT JOIN Users u_assignee ON i.assigned_to_id = u_assignee.user_id
            WHERE i.issue_id = ?;
        `, [id]);
        
        res.json(updatedIssueRows[0]);

    } catch (error) {
        await connection.rollback();
        console.error('Error during manual escalation:', error);
        res.status(500).json({ message: "Failed to process manual escalation." });
    } finally {
        connection.release();
    }
});


// 8. GET /api/agents: List of Agents for Manager Assignment Modal
app.get('/api/agents', async (req, res) => {
    try {
        const [rows] = await pool.query(`
            SELECT user_id, username, user_role 
            FROM Users 
            WHERE user_role IN ('Agent_L1', 'Agent_L2') 
            ORDER BY user_role DESC, username ASC;
        `);
        res.json(rows);
    } catch (error) {
        console.error('Error fetching agents:', error);
        res.status(500).json({ message: "Failed to fetch agents list." });
    }
});

// 9. PUT /api/issues/:id/assign: Manager triaging/assignment (NEW)
app.put('/api/issues/:id/assign', async (req, res) => {
    const { id } = req.params;
    const { assignedToId, priority, severity, triagedById, triagedByRole } = req.body; 

    if (triagedByRole !== 'Manager') {
        return res.status(403).json({ message: "Only Managers can triage and assign issues." });
    }
    if (!assignedToId || !priority || !severity) {
        return res.status(400).json({ message: "Missing required triage fields (assignee, priority, severity)." });
    }

    const connection = await pool.getConnection(); 
    await connection.beginTransaction();

    try {
        // 1. Update the Issues table (set initial values)
        const updateQuery = 'UPDATE Issues SET assigned_to_id = ?, priority = ?, severity = ?, status = ? WHERE issue_id = ?';
        // When triaging, the status changes from 'Open' to 'In Progress'
        await connection.query(updateQuery, [assignedToId, priority, severity, 'In Progress', id]); 

        // 2. Log the assignment event (Manager is changing the state)
        const logQuery = 'INSERT INTO IssueLog (issue_id, old_status, new_status, changed_by_id) VALUES (?, ?, ?, ?)';
        await connection.query(logQuery, [id, 'Open', 'In Progress', triagedById]);
        
        await connection.commit(); 

        // Fetch and return the updated issue
        const [updatedIssueRows] = await pool.query(`
            SELECT i.*, r.username AS reporter_name, a.username AS assigned_to_name, u_assignee.user_role AS assignee_role 
            FROM Issues i 
            JOIN Users r ON i.reporter_id = r.user_id
            LEFT JOIN Users a ON i.assigned_to_id = a.user_id
            LEFT JOIN Users u_assignee ON i.assigned_to_id = u_assignee.user_id
            WHERE i.issue_id = ?;
        `, [id]);
        
        res.json(updatedIssueRows[0]);

    } catch (error) {
        await connection.rollback(); 
        console.error('Error in assignment transaction:', error);
        res.status(500).json({ message: "Transaction failed during issue assignment." });
    } finally {
        connection.release(); 
    }
});


// Start server listener
app.listen(port, () => {
    console.log(`Server running on http://localhost:${port}`);
});