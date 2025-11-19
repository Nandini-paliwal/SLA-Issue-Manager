CREATE TABLE Users (
    user_id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(50) UNIQUE NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    user_role ENUM('Reporter', 'Agent_L1', 'Agent_L2', 'Manager') NOT NULL DEFAULT 'Reporter',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);


CREATE TABLE Issues (
    issue_id INT AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    description TEXT,
    priority ENUM('Low', 'Medium', 'High', 'Critical') NOT NULL DEFAULT 'Medium',
    status ENUM('Open', 'In Progress', 'Awaiting Info', 'Resolved', 'Closed') NOT NULL DEFAULT 'Open',
    severity ENUM('Minor', 'Major', 'Blocker') NOT NULL DEFAULT 'Minor',

    reporter_id INT NOT NULL,
    assigned_to_id INT COMMENT 'The user currently responsible',
    FOREIGN KEY (reporter_id) REFERENCES Users(user_id) ON DELETE RESTRICT,
    FOREIGN KEY (assigned_to_id) REFERENCES Users(user_id) ON DELETE SET NULL,

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IssueLog (
    log_id INT AUTO_INCREMENT PRIMARY KEY,
    issue_id INT NOT NULL,
    old_status ENUM('Open', 'In Progress', 'Awaiting Info', 'Resolved', 'Closed'),
    new_status ENUM('Open', 'In Progress', 'Awaiting Info', 'Resolved', 'Closed') NOT NULL,
    changed_by_id INT COMMENT 'The user who made the status change',

    changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (issue_id) REFERENCES Issues(issue_id) ON DELETE CASCADE,
    FOREIGN KEY (changed_by_id) REFERENCES Users(user_id) ON DELETE SET NULL
);

USE sla_pro_db;

INSERT INTO Users (username, email, user_role) VALUES 
('L1_Alice', 'alice@sla.com', 'Agent_L1'),
('L2_Bob', 'bob@sla.com', 'Agent_L2'),
('Mngr_Carol', 'carol@sla.com', 'Manager'),
('Rptr_David', 'david@sla.com', 'Reporter');

INSERT INTO Issues (title, description, priority, status, severity, reporter_id, assigned_to_id) VALUES
('System Login Failure', 'Users cannot access the app - critical business impact.', 'Critical', 'Open', 'Blocker', 4, 1),
('Report button misaligned', 'The export button is shifted 2px to the left.', 'Low', 'In Progress', 'Minor', 4, 1),
('Payment Gateway Timeout', '503 error on checkout endpoint since 9 AM.', 'High', 'Awaiting Info', 'Major', 4, 2);