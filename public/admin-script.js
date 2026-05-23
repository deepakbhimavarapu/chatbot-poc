document.addEventListener('DOMContentLoaded', () => {
  loadSimulations();
  loadReports();

  // Create simulation form handler
  const createForm = document.getElementById('createSimForm');
  createForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const name = document.getElementById('simName').value;
    const botName = document.getElementById('botName').value;
    const botSubtitle = document.getElementById('botSubtitle').value;
    const userName = document.getElementById('userName').value;
    const greeting = document.getElementById('greeting').value;
    const systemPrompt = document.getElementById('systemPrompt').value;
    const evaluationCriteria = document.getElementById('evaluationCriteria').value;

    try {
      const response = await fetch('/api/simulations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          name,
          botName,
          botSubtitle,
          userName,
          greeting,
          systemPrompt,
          evaluationCriteria
        })
      });

      if (!response.ok) {
        throw new Error('Failed to create simulation');
      }

      showToast('Simulation created successfully!');
      createForm.reset();
      loadSimulations();
    } catch (error) {
      console.error(error);
      alert('Error creating simulation: ' + error.message);
    }
  });
});

// Load Simulations from API
async function loadSimulations() {
  const container = document.getElementById('simulationsList');
  try {
    const response = await fetch('/api/simulations');
    const simulations = await response.json();

    if (simulations.length === 0) {
      container.innerHTML = `
        <div style="color: var(--text-secondary); text-align: center; margin: 3rem 0;">
          <p>No active simulations found.</p>
          <p style="font-size: 0.85rem; margin-top: 8px;">Use the form to create your first scenario.</p>
        </div>
      `;
      return;
    }

    container.innerHTML = simulations.map(sim => {
      const origin = window.location.origin;
      const playUrl = `${origin}/play.html?sim=${sim.id}`;

      return `
        <div class="sim-item">
          <div class="sim-info">
            <h4>${escapeHtml(sim.name)}</h4>
            <p>Bot: ${escapeHtml(sim.botName)} (${escapeHtml(sim.botSubtitle || 'No Role')}) | User: ${escapeHtml(sim.userName)}</p>
            <p style="font-size: 0.75rem; color: var(--accent-color); margin-top: 4px; word-break: break-all;">Link: ${playUrl}</p>
          </div>
          <div class="sim-actions">
            <button class="btn btn-secondary btn-sm" onclick="copyLink('${playUrl}')" style="padding: 4px 8px; font-size: 0.8rem;">Copy Link</button>
            <a href="/play.html?sim=${sim.id}" target="_blank" class="btn btn-primary btn-sm" style="padding: 4px 8px; font-size: 0.8rem; text-decoration: none;">Try Bot</a>
          </div>
        </div>
      `;
    }).join('');

  } catch (error) {
    console.error(error);
    container.innerHTML = '<p style="color: var(--danger-color); text-align: center;">Error loading simulations.</p>';
  }
}

// Load Student Reports from API
async function loadReports() {
  const container = document.getElementById('studentReportsList');
  try {
    const response = await fetch('/api/sessions');
    const sessions = await response.json();

    const completedSessions = sessions.filter(s => s.status === 'completed');

    if (completedSessions.length === 0) {
      container.innerHTML = `
        <tr>
          <td colspan="6" style="color: var(--text-secondary); text-align: center; padding: 2rem;">No student attempts logged yet.</td>
        </tr>
      `;
      return;
    }

    container.innerHTML = completedSessions.map(sess => {
      const score = sess.report ? sess.report.overallScore : 'N/A';
      const grade = sess.report ? sess.report.grade : 'N/A';
      const scoreColor = score >= 80 ? 'var(--success-color)' : (score >= 60 ? 'var(--accent-color)' : 'var(--danger-color)');

      return `
        <tr style="border-bottom: 1px solid var(--border-color); color: var(--text-primary);">
          <td style="padding: 12px 8px; font-weight: 500;">${escapeHtml(sess.studentName)}</td>
          <td style="padding: 12px 8px;">${escapeHtml(sess.simName)}</td>
          <td style="padding: 12px 8px;"><span style="color: var(--success-color); font-size: 0.85rem;">● Completed</span></td>
          <td style="padding: 12px 8px; font-weight: 600;">${grade}</td>
          <td style="padding: 12px 8px; font-weight: 600; color: ${scoreColor}">${score}%</td>
          <td style="padding: 12px 8px; text-align: right;">
            <button class="btn btn-secondary btn-sm" onclick="viewReport('${sess.id}')" style="padding: 4px 10px; font-size: 0.8rem;">View Report</button>
          </td>
        </tr>
      `;
    }).join('');

  } catch (error) {
    console.error(error);
    container.innerHTML = '<tr><td colspan="6" style="color: var(--danger-color); text-align: center; padding: 1rem;">Failed to load reports.</td></tr>';
  }
}

// Copy Student Link to Clipboard
function copyLink(link) {
  navigator.clipboard.writeText(link).then(() => {
    showToast('Student play link copied to clipboard!');
  }).catch(err => {
    console.error('Could not copy link: ', err);
  });
}

// Display Toast Alert
function showToast(message) {
  const toast = document.getElementById('toast');
  toast.innerText = message;
  toast.style.display = 'block';
  setTimeout(() => {
    toast.style.display = 'none';
  }, 3000);
}

// View Specific Report details
let currentReportData = null;

async function viewReport(sessionId) {
  try {
    const response = await fetch(`/api/sessions/${sessionId}`);
    if (!response.ok) throw new Error('Session not found');
    const data = await response.json();
    const session = data.session;
    const report = session.report;

    if (!report) {
      alert('This session has no evaluation report generated.');
      return;
    }

    currentReportData = report;

    // Fill Modal details
    document.getElementById('reportSimName').innerText = data.simulation ? data.simulation.name : 'Negotiation Simulation';
    document.getElementById('reportStudentMeta').innerText = `Student: ${session.studentName} | Date: ${new Date(session.closedAt).toLocaleDateString()}`;
    
    const scoreBadge = document.getElementById('reportScore');
    scoreBadge.innerText = `${report.grade} (${report.overallScore}%)`;

    document.getElementById('evalSummary').innerText = report.summary;
    document.getElementById('evalConcessions').innerText = report.concessionPatternAnalysis;
    document.getElementById('evalDetails').innerText = report.agreementDetails || 'No agreement details documented.';

    // Populate strengths list
    const strengthsContainer = document.getElementById('evalStrengths');
    strengthsContainer.innerHTML = report.strengths.map(s => `
      <div class="report-list-item strength-item">${escapeHtml(s)}</div>
    `).join('');

    // Populate weaknesses list
    const weaknessesContainer = document.getElementById('evalWeaknesses');
    weaknessesContainer.innerHTML = report.weaknesses.map(w => `
      <div class="report-list-item weakness-item">${escapeHtml(w)}</div>
    `).join('');

    // Render Chat Transcript
    const transcriptContainer = document.getElementById('evalTranscript');
    if (transcriptContainer && session.chatHistory) {
      const simUser = data.simulation ? data.simulation.userName : 'Student';
      const simBot = data.simulation ? data.simulation.botName : 'Bot';
      
      transcriptContainer.innerHTML = session.chatHistory.map(msg => {
        const isUser = msg.role === 'user';
        const senderName = isUser ? simUser : simBot;
        const formattedTime = msg.timestamp ? new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
        const msgClass = isUser ? 'user' : 'model';
        
        return `
          <div class="report-transcript-message ${msgClass}">
            <div class="report-transcript-meta">${escapeHtml(senderName)} <span style="font-size: 0.65rem; color: var(--text-secondary); margin-left: 6px;">${formattedTime}</span></div>
            <div class="report-transcript-text">${escapeHtml(msg.text).replace(/\n/g, '<br>')}</div>
          </div>
        `;
      }).join('');
    }

    // Default to summary tab
    document.querySelector('.tab-btn.active').classList.remove('active');
    document.querySelector('.tab-btn').classList.add('active');
    document.querySelector('.tab-content.active').classList.remove('active');
    document.getElementById('summaryTab').classList.add('active');

    // Show Overlay
    document.getElementById('reportOverlay').style.display = 'flex';

  } catch (error) {
    console.error(error);
    alert('Failed to load report: ' + error.message);
  }
}

// Close Modal
function closeReport() {
  document.getElementById('reportOverlay').style.display = 'none';
}

// Switch tabs inside modal
window.switchTab = function(event, tabId) {
  // Deactivate all tabs
  const tabButtons = document.querySelectorAll('.tab-btn');
  const tabContents = document.querySelectorAll('.tab-content');

  tabButtons.forEach(btn => btn.classList.remove('active'));
  tabContents.forEach(content => content.classList.remove('active'));

  // Activate chosen tab
  event.currentTarget.classList.add('active');
  document.getElementById(tabId).classList.add('active');
};

// Helper to escape HTML characters safely
function escapeHtml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
