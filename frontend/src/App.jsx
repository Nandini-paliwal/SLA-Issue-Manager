// Main React Component for SLA Pro: Automated Escalation System (v11 - Final Working RBAC)

import React, { useState, useEffect, useContext, createContext } from 'react';
import { RefreshCcw, CheckCircle, Clock, AlertTriangle, Zap, User, BookOpen, X, ChevronRight, LogOut, Lock, UserPlus, Shield, Send, CornerUpRight } from 'lucide-react'; 

// --- Configuration and Constants ---
const API_BASE_URL = 'http://localhost:3001/api';

const PRIORITY_OPTIONS = ['Low', 'Medium', 'High', 'Critical'];
const SEVERITY_OPTIONS = ['Minor', 'Major', 'Blocker'];

const PRIORITY_COLORS = {
  Critical: 'bg-red-600', High: 'bg-orange-500', Medium: 'bg-yellow-400', Low: 'bg-green-500',
};

const STATUS_COLORS = {
  Open: 'bg-red-100 text-red-800 border-red-300',
  'In Progress': 'bg-blue-100 text-blue-800 border-blue-300',
  'Awaiting Info': 'bg-yellow-100 text-yellow-800 border-yellow-300',
  Resolved: 'bg-green-100 text-green-800 border-green-300',
  Closed: 'bg-gray-200 text-gray-700 border-gray-400',
};


// --- AUTHENTICATION CONTEXT ---
const AuthContext = createContext(null);

// --- History Modal Component (Standard) ---
const HistoryModal = ({ issueId, issueTitle, closeModal, history }) => {
  const formatTime = (timestamp) => new Date(timestamp).toLocaleString();
  
  return (
    <div className="fixed inset-0 bg-gray-900 bg-opacity-75 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="p-5 border-b flex justify-between items-center bg-indigo-700 text-white rounded-t-xl">
          <h3 className="text-xl font-bold">History for Issue #{issueId}</h3>
          <button onClick={closeModal} className="text-gray-200 hover:text-white transition">
            <X className="w-6 h-6" />
          </button>
        </div>
        
        {/* History Log */}
        <div className="p-5 space-y-4 overflow-y-auto flex-grow">
          <div className="text-sm font-medium text-gray-700 mb-4 border-b pb-2">
             <span className="font-semibold">{issueTitle}</span>
          </div>
          {history.length > 0 ? history.map((log, index) => (
            <div key={log.log_id} className="flex items-start space-x-4">
                <div className="flex flex-col items-center">
                    <div className="w-3 h-3 bg-indigo-500 rounded-full flex-shrink-0 mt-1.5" />
                    {index < history.length - 1 && <div className="w-px h-10 bg-indigo-300" />}
                </div>
                <div className="flex-1 pb-4">
                    <div className="flex justify-between items-center text-xs text-gray-500">
                        <span className="flex items-center font-medium text-gray-700">
                           <User className="w-3 h-3 mr-1 text-indigo-500" /> {log.changed_by_name}
                        </span>
                        <span>{formatTime(log.changed_at)}</span>
                    </div>

                    <p className="text-sm mt-1">
                        Status transitioned from 
                        <span className="font-medium text-gray-500"> {log.old_status}</span> 
                        <ChevronRight className="w-3 h-3 inline mx-1" />
                        <span className={`font-semibold px-1 rounded ${STATUS_COLORS[log.new_status]}`}> {log.new_status}</span>
                    </p>
                </div>
            </div>
          )) : (
            <p className="text-center text-gray-500 py-4">No history logged for this issue yet.</p>
          )}
        </div>
        
        <div className="p-4 border-t bg-gray-50 text-right rounded-b-xl">
          <button onClick={closeModal} className="px-4 py-2 bg-gray-300 text-gray-800 rounded-lg hover:bg-gray-400 font-medium">
            Close
          </button>
        </div>
      </div>
    </div>
  );
};


// --- Manual Escalation Feature ---
const EscalationButton = ({ issue, onEscalate }) => {
    const { user } = useContext(AuthContext); // Get user for auth check
    const isManager = user.user_role === 'Manager';
    const isAgent = ['Agent_L1', 'Agent_L2'].includes(user.user_role);

    // Authorization Check: Must be Agent assigned the issue OR Manager
    const isAssignedToMe = user.username === issue.assigned_to_name;
    const isAuthorized = isManager || (isAgent && isAssignedToMe);
    
    if (!isAuthorized || !issue.assigned_to_id) return null; 

    const handleEscalateClick = () => {
        if (window.confirm(`Are you sure you want to manually escalate Issue #${issue.issue_id} (${issue.title})?`)) {
            // Pass the ID/Role of the person clicking the button (from context)
            onEscalate(issue.issue_id, user.user_id, user.user_role);
        }
    };

    return (
        <button
            onClick={handleEscalateClick}
            disabled={issue.assignee_role === 'Manager'}
            className={`w-full mt-2 py-2 rounded-lg text-white font-semibold transition duration-300 ${
                issue.assignee_role === 'Manager'
                    ? 'bg-gray-500 cursor-not-allowed'
                    : 'bg-red-500 hover:bg-red-600'
            }`}
        >
            <Zap className="w-4 h-4 inline mr-2" /> Manual Escalate
        </button>
    );
};


// --- Triage Modal Component (Manager Only) ---
const TriageModal = ({ issue, closeModal, onAssign }) => {
    const { user } = useContext(AuthContext); 
    const [agents, setAgents] = useState([]);
    const [selectedAgent, setSelectedAgent] = useState('');
    const [priority, setPriority] = useState(issue.priority || 'Medium');
    const [severity, setSeverity] = useState(issue.severity || 'Minor');
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');

    // Fetch list of Agents (L1/L2)
    useEffect(() => {
        const fetchAgents = async () => {
            try {
                const response = await fetch(`${API_BASE_URL}/agents`);
                const data = await response.json();
                setAgents(data);
                if (data.length > 0) {
                    setSelectedAgent(data[0].user_id);
                }
            } catch (err) {
                setError('Failed to load agent list.');
            }
        };
        fetchAgents();
    }, []);

    const handleAssign = (e) => {
        e.preventDefault();
        setError('');
        if (!selectedAgent) {
            setError("Please select an agent.");
            return;
        }

        setIsLoading(true);
        // Call the parent handler which triggers the API call
        onAssign(issue.issue_id, selectedAgent, priority, severity, user.user_id, user.user_role);
        closeModal();
    };

    return (
        <div className="fixed inset-0 bg-gray-900 bg-opacity-75 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg">
                <div className="p-5 border-b flex justify-between items-center bg-indigo-700 text-white rounded-t-xl">
                    <h3 className="text-xl font-bold">Triage & Assign Issue #{issue.issue_id}</h3>
                    <button onClick={closeModal} className="text-gray-200 hover:text-white transition">
                        <X className="w-6 h-6" />
                    </button>
                </div>
                
                <form onSubmit={handleAssign} className="p-5 space-y-4">
                    <p className="text-sm text-gray-600 font-semibold">{issue.title}</p>
                    {error && <div className="bg-red-100 text-red-700 p-3 rounded-lg text-sm">{error}</div>}

                    {/* Assignment Dropdown */}
                    <div className="space-y-1">
                        <label className="block text-gray-700 text-sm font-medium">Assign To</label>
                        <select
                            value={selectedAgent}
                            onChange={(e) => setSelectedAgent(e.target.value)}
                            className="w-full px-4 py-2 border rounded-lg"
                            disabled={isLoading}
                        >
                            {agents.map(agent => (
                                <option key={agent.user_id} value={agent.user_id}>
                                    {agent.username} ({agent.user_role})
                                </option>
                            ))}
                        </select>
                    </div>

                    {/* Priority Dropdown (Manager decides) */}
                    <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1">
                            <label className="block text-gray-700 text-sm font-medium">Priority</label>
                            <select
                                value={priority}
                                onChange={(e) => setPriority(e.target.value)}
                                className="w-full px-4 py-2 border rounded-lg"
                                disabled={isLoading}
                            >
                                {PRIORITY_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                            </select>
                        </div>
                        {/* Severity Dropdown (Manager decides) */}
                        <div className="space-y-1">
                            <label className="block text-gray-700 text-sm font-medium">Severity</label>
                            <select
                                value={severity}
                                onChange={(e) => setSeverity(e.target.value)}
                                className="w-full px-4 py-2 border rounded-lg"
                                disabled={isLoading}
                            >
                                {SEVERITY_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                            </select>
                        </div>
                    </div>
                    
                    <div className="flex justify-end space-x-3 pt-2">
                        <button type="button" onClick={closeModal} className="px-4 py-2 bg-gray-300 text-gray-800 rounded-lg hover:bg-gray-400 font-medium">
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={isLoading}
                            className="px-4 py-2 bg-indigo-600 text-white rounded-lg font-semibold hover:bg-indigo-700 disabled:opacity-50 flex items-center"
                        >
                            {isLoading ? 'Assigning...' : 'Triage & Assign'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};


// --- Issue Card Component (Final Display & Logic) ---
const IssueCard = ({ issue, onStatusChange, onEscalate, onAssign }) => {
  const { user } = useContext(AuthContext); 
  const [newStatus, setNewStatus] = useState(issue.status);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  const [history, setHistory] = useState([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isTriageModalOpen, setIsTriageModalOpen] = useState(false);


  const isEscalated = issue.assignee_role === 'Agent_L2' || issue.assignee_role === 'Manager';
  const formatTime = (timestamp) => new Date(timestamp).toLocaleString();
  
  // --- CLIENT-SIDE AUTHORIZATION LOGIC ---
  const isAssignedToMe = user.username === issue.assigned_to_name;
  const isManager = user.user_role === 'Manager';
  const isAgent = ['Agent_L1', 'Agent_L2'].includes(user.user_role);
  const isUnassigned = !issue.assigned_to_id; 

  // MANAGER ABILITY: Manager sees Triage button if unassigned.
  const needsTriage = isManager && isUnassigned; 
  
  // AGENT ABILITY: Agent can update status if assigned to them.
  const canUpdate = isAgent && isAssignedToMe;
  
  // MANAGER OVERRIDE: Manager can update status even if not assigned.
  const canManagerUpdate = isManager && !isUnassigned;
  
  // Reporter check (for hiding inputs)
  const isReporter = user.user_role === 'Reporter';

  // --- END CLIENT-SIDE AUTHORIZATION LOGIC ---

  const getPriorityIcon = (priority) => {
    switch (priority) {
      case 'Critical': return <Zap className="w-4 h-4 text-red-700" />;
      case 'High': return <AlertTriangle className="w-4 h-4 text-orange-700" />;
      default: return <Clock className="w-4 h-4 text-gray-600" />;
    }
  };

  const handleUpdateClick = () => {
    if (newStatus !== issue.status) {
      onStatusChange(issue.issue_id, newStatus, user.user_id, user.user_role); 
    }
  };

  const openHistoryModal = async () => {
    setIsHistoryLoading(true);
    try {
        const response = await fetch(`${API_BASE_URL}/issues/${issue.issue_id}/history`);
        if (!response.ok) {
            throw new Error('Failed to fetch history.');
        }
        const data = await response.json();
        setHistory(data);
        setIsModalOpen(true);
    } catch (error) {
        console.error("Error loading history:", error);
        alert("Failed to load history data.");
    } finally {
        setIsHistoryLoading(false);
    }
  };

  return (
    <>
      <div className={`bg-white p-6 shadow-xl rounded-lg border-l-4 ${PRIORITY_COLORS[issue.priority].replace('bg', 'border')} hover:shadow-2xl transition duration-300`}>
        <div className="flex justify-between items-start mb-4 border-b pb-3">
          <div className="flex flex-col flex-1 min-w-0">
            <div className="flex items-center space-x-2">
              {getPriorityIcon(issue.priority)}
              <h2 className="text-lg font-semibold text-gray-900 truncate">{issue.title}</h2>
            </div>
            <p className="text-xs font-medium text-gray-500 mt-1">Severity: {issue.severity}</p>
          </div>
          
          <span className={`px-3 py-1 text-xs font-medium rounded-full ${PRIORITY_COLORS[issue.priority] || 'bg-gray-200'} text-white shadow-md`}>
            {issue.priority}
          </span>
        </div>

        <p className="text-sm text-gray-600 mb-4 italic h-12 overflow-hidden">{issue.description}</p>

        <div className="grid grid-cols-2 gap-y-2 text-sm mb-4 border-t pt-4">
          <div className="font-medium text-gray-700 flex items-center"><User className="w-4 h-4 mr-1 text-gray-500"/> Assigned To:</div>
          <div className={`text-sm ${isUnassigned ? 'text-gray-500 italic' : (isEscalated ? 'text-red-600 font-bold' : 'text-blue-600 font-semibold')}`}>
            {issue.assigned_to_name || 'Triage Required'}
            <span className="text-xs ml-1 text-gray-500"> ({issue.assignee_role || 'N/A'})</span>
          </div>

          <div className="font-medium text-gray-700">Status:</div>
          <div className={`text-xs font-medium border rounded-full text-center px-2 py-0.5 ${STATUS_COLORS[issue.status]}`}>{issue.status}</div>

          <div className="font-medium text-gray-700">Reporter:</div>
          <div className="text-gray-500">{issue.reporter_name}</div>

          <div className="font-medium text-gray-700">Created:</div>
          <div className="text-gray-500 text-xs">{formatTime(issue.created_at)}</div>
        </div>

        <div className="pt-4 border-t border-gray-100 space-y-3">
          
          {/* Triage/Assignment Button for Manager (Unassigned issues only) */}
          {needsTriage && (
             <button
                onClick={() => setIsTriageModalOpen(true)}
                className="w-full py-2 rounded-lg bg-green-500 text-white font-semibold hover:bg-green-600 shadow-lg transition"
            >
                <CornerUpRight className="w-5 h-5 inline mr-2" /> Assign / Triage Issue
            </button>
          )}

          {/* Regular Update Controls (Visible if assigned and Manager, OR assigned and Agent) */}
          {(canUpdate || canManagerUpdate) && !needsTriage && (
            <div className="flex items-center space-x-2">
              <label htmlFor={`status-select-${issue.issue_id}`} className="text-sm font-medium text-gray-700">Change Status:</label>
              <select
                id={`status-select-${issue.issue_id}`}
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value)}
                className={`flex-grow p-2 border rounded-lg text-sm transition-colors`}
              >
                {['Open', 'In Progress', 'Awaiting Info', 'Resolved', 'Closed'].map(status => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
            </div>
          )}
          
          <div className="flex space-x-3">
            {/* Update Button */}
            {(canUpdate || canManagerUpdate) && !needsTriage && (
                <button
                  onClick={handleUpdateClick}
                  disabled={newStatus === issue.status}
                  className={`flex-1 py-2 rounded-lg text-white font-semibold transition-all duration-300 ${
                    newStatus === issue.status
                      ? 'bg-gray-400 cursor-not-allowed'
                      : 'bg-indigo-600 hover:bg-indigo-700 shadow-lg'
                  }`}
                >
                  <CheckCircle className="w-5 h-5 inline mr-2" /> Update Status
                </button>
            )}
            
            {/* View Only Button (for Reporters and Agents who don't own the issue) */}
            {!(canUpdate || canManagerUpdate) && !needsTriage && (
                <button
                  disabled
                  className="flex-1 py-2 rounded-lg bg-gray-400 text-white font-semibold cursor-not-allowed"
                >
                  <Shield className="w-4 h-4 inline mr-2" /> View Only
                </button>
            )}
            
            {/* History Button (always visible) */}
            <button
                onClick={openHistoryModal}
                disabled={isHistoryLoading}
                className={`${(canUpdate || canManagerUpdate) && !needsTriage ? 'w-1/3' : 'w-full'} py-2 bg-gray-200 text-gray-800 rounded-lg hover:bg-gray-300 font-medium flex items-center justify-center space-x-1`}
            >
                {isHistoryLoading ? 'Loading...' : <BookOpen className="w-4 h-4" />}
                {!isHistoryLoading && <span>History</span>}
            </button>
          </div>
          
          {/* Manual Escalation Button: Only visible to Agents assigned the issue OR Managers */}
          {issue.assigned_to_id && (isManager || (isAgent && isAssignedToMe)) && 
             <EscalationButton issue={issue} onEscalate={onEscalate} currentAssigneeRole={user.user_role} />
          }
        </div>
      </div>
      
      {isModalOpen && (
        <HistoryModal
          issueId={issue.issue_id}
          issueTitle={issue.title}
          closeModal={() => setIsModalOpen(false)}
          history={history}
        />
      )}
      {isTriageModalOpen && (
          <TriageModal
              issue={issue}
              closeModal={() => setIsTriageModalOpen(false)}
              onAssign={onAssign}
          />
      )}
    </>
  );
};


// --- Create Issue Modal Component ---
const CreateIssueModal = ({ user, closeModal, onIssueCreated }) => {
    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');

    const handleCreate = async (e) => {
        e.preventDefault();
        setError('');
        if (!title || !description) {
            setError("Title and description are required.");
            return;
        }

        setIsLoading(true);
        try {
            const response = await fetch(`${API_BASE_URL}/issues`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ 
                    title, 
                    description, 
                    reporterId: user.user_id, 
                    reporterRole: user.user_role 
                }),
            });

            const data = await response.json();

            if (!response.ok) {
                setError(data.message || 'Failed to create issue.');
                return;
            }

            onIssueCreated(); // Refresh dashboard
            closeModal();

        } catch (err) {
            setError('Connection error. Failed to send issue to server.');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-gray-900 bg-opacity-75 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg">
                <div className="p-5 border-b flex justify-between items-center bg-indigo-700 text-white rounded-t-xl">
                    <h3 className="text-xl font-bold">Create New Issue</h3>
                    <button onClick={closeModal} className="text-gray-200 hover:text-white transition">
                        <X className="w-6 h-6" />
                    </button>
                </div>
                
                <form onSubmit={handleCreate} className="p-5 space-y-4">
                    <p className="text-sm text-gray-600">
                        Submitted by: <span className="font-semibold">{user.username}</span>. Initial assignment requires Manager triage.
                    </p>
                    
                    <div className="space-y-1">
                        <label className="block text-gray-700 text-sm font-medium">Issue Title</label>
                        <input
                            type="text"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            className="w-full px-4 py-2 border rounded-lg"
                            placeholder="Brief summary of the problem"
                            disabled={isLoading}
                            required
                        />
                    </div>
                    
                    <div className="space-y-1">
                        <label className="block text-gray-700 text-sm font-medium">Description</label>
                        <textarea
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                            className="w-full px-4 py-2 border rounded-lg min-h-[100px]"
                            placeholder="Provide details and steps to reproduce"
                            disabled={isLoading}
                            required
                        />
                    </div>

                    {error && <div className="bg-red-100 text-red-700 p-3 rounded-lg text-sm">{error}</div>}

                    <div className="flex justify-end space-x-3 pt-2">
                        <button type="button" onClick={closeModal} className="px-4 py-2 bg-gray-300 text-gray-800 rounded-lg hover:bg-gray-400 font-medium">
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={isLoading}
                            className="px-4 py-2 bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700 disabled:opacity-50 flex items-center"
                        >
                            <Send className="w-4 h-4 mr-2" />
                            {isLoading ? 'Submitting...' : 'Submit Issue'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};


// --- Dashboard Component (The main application view) ---
const Dashboard = ({ onStatusChange, onEscalate, onAssign }) => {
    const { user, logout } = useContext(AuthContext);
    const [issues, setIssues] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState(null);
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

    const API_URL = `${API_BASE_URL}/issues?userId=${user.user_id}&userRole=${user.user_role}`;

    // Handler for Manual Escalation
    const handleEscalate = async (issueId, currentAssigneeId, currentAssigneeRole) => {
        try {
            const response = await fetch(`${API_BASE_URL}/issues/${issueId}/escalate`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ currentAssigneeId, currentAssigneeRole }),
            });

            const data = await response.json();
            if (!response.ok) {
                alert(`Escalation Failed: ${data.message}`);
            } else {
                alert(`Issue #${issueId} successfully escalated to ${data.assignee_role || 'Manager'}.`);
                fetchIssues(); // Refresh to show new assignment
            }
        } catch (err) {
            alert("A network error occurred during escalation.");
        }
    };
    
    // Handler for Manager Assignment/Triage
    const handleAssign = async (issueId, assignedToId, priority, severity, triagedById, triagedByRole) => {
        try {
            const response = await fetch(`${API_BASE_URL}/issues/${issueId}/assign`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ assignedToId, priority, severity, triagedById, triagedByRole }),
            });

            const data = await response.json();
            if (!response.ok) {
                alert(`Assignment Failed: ${data.message}`);
            } else {
                alert(`Issue #${issueId} successfully assigned to ${data.assigned_to_name}. Priority set to ${data.priority}.`);
                fetchIssues(); // Refresh to show new assignment
            }
        } catch (err) {
            alert("A network error occurred during assignment.");
        }
    };


    const fetchIssues = async () => {
        setIsLoading(true);
        setError(null);
        try {
            const response = await fetch(API_URL);
            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }
            const data = await response.json();
            setIssues(data);
        } catch (err) {
            console.error('Fetch Error:', err);
            setError('Failed to load issues. Check if Node.js server is running on port 3001.');
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        fetchIssues();
        const interval = setInterval(fetchIssues, 5000); 
        return () => clearInterval(interval);
    }, [user.user_id, user.user_role]); // Re-fetch when user/role changes

    return (
        <div className="min-h-screen bg-gray-50 p-4 sm:p-8 font-sans">
            <header className="mb-8 flex justify-between items-center border-b pb-4">
                <div>
                    <h1 className="text-3xl font-extrabold text-indigo-700 tracking-tight">SLA Pro Issue Manager</h1>
                    <p className="text-gray-500">Real-time status and automated SLA monitoring dashboard.</p>
                </div>
                <div className="text-right">
                    <button
                        onClick={logout}
                        className="flex items-center px-4 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600 transition duration-150 shadow-md text-sm"
                    >
                        <LogOut className="w-4 h-4 mr-2" /> Logout
                    </button>
                </div>
            </header>
            
            <div className="mb-6 flex flex-col sm:flex-row justify-between items-start sm:items-center bg-white p-4 rounded-xl shadow-lg">
                <p className="text-sm font-medium text-gray-600 mb-4 sm:mb-0">
                    Current Role: <span className="text-indigo-600 font-bold">{user.user_role} (ID: {user.user_id})</span> 
                </p>
                <div className="flex space-x-3">
                    {user.user_role === 'Reporter' && (
                        <button
                            onClick={() => setIsCreateModalOpen(true)}
                            className="flex items-center space-x-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition duration-150 shadow-md"
                        >
                            <Send className="w-4 h-4" /> <span>New Issue</span>
                        </button>
                    )}
                    <button
                        onClick={fetchIssues}
                        className="flex items-center space-x-2 px-4 py-2 bg-indigo-500 text-white rounded-lg hover:bg-indigo-600 transition duration-150 shadow-md disabled:opacity-50"
                        disabled={isLoading}
                    >
                        <RefreshCcw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
                        <span>{isLoading ? 'Loading...' : 'Manual Refresh'}</span>
                    </button>
                </div>
            </div>

            {error && (
                <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded-xl relative mb-6 font-medium" role="alert">
                    <strong className="font-bold">Error: </strong>
                    <span className="block sm:inline ml-2">{error}</span>
                </div>
            )}

            {isLoading && !error && (
                <div className="text-center py-10 text-gray-500 bg-white rounded-xl shadow-lg">
                    <RefreshCcw className="w-8 h-8 mx-auto animate-spin text-indigo-500" />
                    <p>Fetching data...</p>
                </div>
            )}
            
            {issues.length === 0 && !isLoading && (
                <div className="text-center py-10 text-gray-500 bg-white rounded-xl shadow-lg">
                    <p>No issues found for your role. Try creating one!</p>
                </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {issues.map((issue) => (
                    <IssueCard 
                        key={issue.issue_id} 
                        issue={issue} 
                        onStatusChange={onStatusChange} 
                        onEscalate={handleEscalate}
                        onAssign={handleAssign}
                    />
                ))}
            </div>
            
            <footer className="mt-10 text-center text-sm text-gray-400 border-t pt-4">
                <p>SLA Pro: Automated Escalation System. Built with React, Node.js, Express, and MySQL.</p>
            </footer>
            
            {isCreateModalOpen && <CreateIssueModal user={user} closeModal={() => setIsCreateModalOpen(false)} onIssueCreated={fetchIssues} />}
        </div>
    );
};


// --- Login and Register Components (Standard) ---
const LoginScreen = ({ setView }) => {
    const { login } = useContext(AuthContext);
    const [username, setUsername] = useState('');
    const [error, setError] = useState('');
    const [isLoading, setIsLoading] = useState(false);

    const handleLogin = async (e) => {
        e.preventDefault();
        setError('');
        setIsLoading(true);
        if (username.length === 0) {
            setError("Username cannot be empty.");
            setIsLoading(false);
            return;
        }

        try {
            const response = await fetch(`${API_BASE_URL}/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username }), 
            });

            const data = await response.json();

            if (!response.ok) {
                setError(data.message || 'Login failed. Check credentials.');
                return;
            }

            login(data.user); 

        } catch (err) {
            setError('Connection error. Is the Node.js server running?');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="min-h-screen flex items-center justify-center bg-gray-100 p-4">
            <div className="bg-white p-8 rounded-xl shadow-2xl w-full max-w-sm">
                <div className="flex justify-center mb-6">
                    <Lock className="w-10 h-10 text-indigo-600" />
                </div>
                <h2 className="text-2xl font-bold text-center text-gray-800 mb-6">SLA Pro Login</h2>
                
                <form onSubmit={handleLogin}>
                    <div className="mb-4">
                        <label className="block text-gray-700 text-sm font-medium mb-2">Username (e.g., alice, carol, david)</label>
                        <input
                            type="text"
                            value={username}
                            onChange={(e) => setUsername(e.target.value)}
                            className="w-full px-4 py-2 border rounded-lg focus:ring-indigo-500 focus:border-indigo-500"
                            placeholder="Enter username"
                            disabled={isLoading}
                        />
                    </div>
                    <div className="mb-6">
                        <label className="block text-gray-700 text-sm font-medium mb-2">Password (Mock)</label>
                        <input
                            type="password"
                            value={username}
                            disabled
                            className="w-full px-4 py-2 border rounded-lg bg-gray-50 text-gray-500"
                            placeholder="Same as username"
                        />
                    </div>

                    {error && <div className="bg-red-100 text-red-700 p-3 rounded-lg text-sm mb-4">{error}</div>}

                    <button
                        type="submit"
                        disabled={isLoading}
                        className="w-full bg-indigo-600 text-white py-2 rounded-lg font-semibold hover:bg-indigo-700 transition duration-150 disabled:opacity-50"
                    >
                        {isLoading ? 'Authenticating...' : 'Login'}
                    </button>
                </form>

                <div className="mt-4 text-center text-sm">
                    <button onClick={() => setView('register')} className="text-indigo-600 hover:text-indigo-800">
                        <UserPlus className="w-4 h-4 inline mr-1" /> New Reporter? Register here.
                    </button>
                </div>
            </div>
        </div>
    );
};

const RegisterScreen = ({ setView }) => {
    const [username, setUsername] = useState('');
    const [email, setEmail] = useState('');
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const [isLoading, setIsLoading] = useState(false);

    const handleRegister = async (e) => {
        e.preventDefault();
        setError('');
        setMessage('');
        setIsLoading(true);

        try {
            const response = await fetch(`${API_BASE_URL}/register`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, email }),
            });

            const data = await response.json();

            if (!response.ok) {
                setError(data.message || 'Registration failed.');
                return;
            }

            setMessage(data.message + ' You can now log in.');

        } catch (err) {
            setError('Connection error. Is the Node.js server running?');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="min-h-screen flex items-center justify-center bg-gray-100 p-4">
            <div className="bg-white p-8 rounded-xl shadow-2xl w-full max-w-sm">
                <div className="flex justify-center mb-6">
                    <UserPlus className="w-10 h-10 text-green-600" />
                </div>
                <h2 className="text-2xl font-bold text-center text-gray-800 mb-6">New Reporter Registration</h2>
                
                <form onSubmit={handleRegister}>
                    <div className="mb-4">
                        <label className="block text-gray-700 text-sm font-medium mb-2">Username (Will be your password)</label>
                        <input
                            type="text"
                            value={username}
                            onChange={(e) => setUsername(e.target.value)}
                            className="w-full px-4 py-2 border rounded-lg"
                            placeholder="Choose a username"
                            disabled={isLoading}
                        />
                    </div>
                    <div className="mb-6">
                        <label className="block text-gray-700 text-sm font-medium mb-2">Email</label>
                        <input
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            className="w-full px-4 py-2 border rounded-lg"
                            placeholder="Enter email"
                            disabled={isLoading}
                        />
                    </div>

                    {error && <div className="bg-red-100 text-red-700 p-3 rounded-lg text-sm mb-4">{error}</div>}
                    {message && <div className="bg-green-100 text-green-700 p-3 rounded-lg text-sm mb-4">{message}</div>}

                    <button
                        type="submit"
                        disabled={isLoading}
                        className="w-full bg-green-600 text-white py-2 rounded-lg font-semibold hover:bg-green-700 transition duration-150 disabled:opacity-50"
                    >
                        {isLoading ? 'Registering...' : 'Register Account'}
                    </button>
                </form>

                <div className="mt-4 text-center text-sm">
                    <button onClick={() => setView('login')} className="text-indigo-600 hover:text-indigo-800">
                        Back to Login
                    </button>
                </div>
            </div>
        </div>
    );
};


// --- Main Application Entry Point ---
const App = () => {
    // 1. Auth State Management
    const [user, setUser] = useState(null);
    const [view, setView] = useState('login'); 

    const login = (userData) => {
        setUser(userData); 
        setView('dashboard');
    };

    const logout = () => {
        setUser(null);
        setView('login');
    };

    const handleStatusChange = (issueId, newStatus, changedById, changedByRole) => {
        
        // This is where the PUT request happens, passing the user's role and ID securely
        const API_URL = `${API_BASE_URL}/issues/${issueId}/status`;

        fetch(API_URL, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ newStatus, changedById, changedByRole }),
        })
        .then(response => response.json().then(data => {
            if (!response.ok) {
                // Display error message from the backend (e.g., "You can only update issues assigned to you.")
                alert(`Authorization Failed: ${data.message}`);
            } else {
                // If successful, the Dashboard component will automatically fetch new data (due to 5s interval)
                console.log("Status updated successfully.");
            }
        }))
        .catch(error => {
            console.error("Fetch Error:", error);
            alert("A network error occurred. Check backend connection.");
        });
    };

    const renderContent = () => {
        // CRITICAL FIX: Ensure the render only attempts to render Dashboard if the user exists
        if (user) {
            // Pass onEscalate down to Dashboard
            return <Dashboard onStatusChange={handleStatusChange} onEscalate={handleStatusChange} onAssign={handleStatusChange} />;
        }
        
        // Render Login/Register if user is not authenticated
        return view === 'login' ? <LoginScreen setView={setView} /> : <RegisterScreen setView={setView} />;
    };

    return (
        <AuthContext.Provider value={{ user, login, logout }}>
            <div className="app-container">
                <style>{`
                    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap');
                    body {
                        font-family: 'Inter', sans-serif;
                    }
                `}</style>
                {/* The renderContent function now handles the initial null check */}
                {renderContent()}
            </div>
        </AuthContext.Provider>
    );
};

export default App;