document.addEventListener('DOMContentLoaded', () => {
  let sessionId = null;
  let simulationData = null;
  let studentName = "";

  const chatMessages = document.getElementById('chatMessages');
  const typingIndicator = document.getElementById('typingIndicator');
  const messageInput = document.getElementById('messageInput');
  const sendMessageBtn = document.getElementById('sendMessageBtn');
  const endNegotiationBtn = document.getElementById('endNegotiationBtn');
  const loadingOverlay = document.getElementById('loadingOverlay');
  const reportOverlay = document.getElementById('reportOverlay');

  // Initialization: check query parameters and session state
  const urlParams = new URLSearchParams(window.location.search);
  sessionId = urlParams.get('session') || sessionStorage.getItem('sessionId');
  const simId = urlParams.get('sim');

  if (!sessionId) {
    if (simId) {
      // Redirect to login page for the given simulation
      window.location.href = `/login.html?sim=${simId}`;
      return;
    } else {
      // Redirect to home if no details exist
      window.location.href = '/';
      return;
    }
  }

  // Set local storage session to persist refreshes nicely
  sessionStorage.setItem('sessionId', sessionId);

  // Load session from API
  loadSession();

  async function loadSession() {
    try {
      const response = await fetch(`/api/sessions/${sessionId}`);
      if (!response.ok) {
        throw new Error('Session not found or expired.');
      }

      const data = await response.json();
      const session = data.session;
      simulationData = data.simulation;
      studentName = session.studentName;

      // Update UI Header
      document.getElementById('chatSimName').innerText = simulationData.name;
      document.getElementById('chatBotMeta').innerText = `Negotiating with: ${simulationData.botName} (${simulationData.botSubtitle || 'No Role'})`;
      document.getElementById('chatUserMeta').innerText = `Playing as: ${simulationData.userName} (${session.studentName})`;

      // Configure instructions PDF link in header if available
      if (simulationData.pdfPath) {
        const playPdfLink = document.getElementById('playPdfLink');
        playPdfLink.href = simulationData.pdfPath;
        playPdfLink.style.display = 'inline-flex';
      }

      // Render existing chat history
      chatMessages.innerHTML = '';
      session.chatHistory.forEach(msg => {
        const senderName = msg.role === 'model' ? simulationData.botName : simulationData.userName;
        appendMessageElement(msg.role, senderName, msg.text, msg.timestamp);
      });

      // Scroll to bottom
      scrollToBottom();

      // Check if session is already completed, if so, render the report directly and block input
      if (session.status === 'completed') {
        disableInputArea();
        renderReport(session.report, session);
      } else {
        // Enable input fields
        messageInput.disabled = false;
        sendMessageBtn.disabled = false;
        messageInput.focus();
      }

    } catch (error) {
      console.error(error);
      chatMessages.innerHTML = `
        <div class="message message-bot">
          <div class="message-meta">Error</div>
          <div class="message-text" style="border-color: var(--danger-color); color: var(--danger-color);">
            Error loading negotiation session: ${error.message}
          </div>
        </div>
      `;
    }
  }

  // Send Message logic
  async function handleSend() {
    const text = messageInput.value.trim();
    if (!text) return;

    // Clear input & disable controls
    messageInput.value = '';
    disableInputArea();

    // Append student message locally
    appendMessageElement('user', simulationData.userName, text, new Date().toISOString());
    scrollToBottom();

    // Show typing animation
    typingIndicator.style.display = 'flex';
    scrollToBottom();

    try {
      const res = await fetch(`/api/sessions/${sessionId}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ message: text })
      });

      if (!res.ok) {
        throw new Error('Failed to get response from negotiation partner.');
      }

      const data = await res.json();

      // Hide typing animation
      typingIndicator.style.display = 'none';

      // Append bot response
      appendMessageElement('model', simulationData.botName, data.reply, new Date().toISOString());
      scrollToBottom();

      // Re-enable inputs
      enableInputArea();
      messageInput.focus();

    } catch (error) {
      console.error(error);
      typingIndicator.style.display = 'none';
      
      appendMessageElement('model', 'System Error', `Failed to deliver message: ${error.message}. Please try again.`, new Date().toISOString());
      scrollToBottom();
      enableInputArea();
    }
  }

  // Add key listener to textarea
  messageInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  });

  sendMessageBtn.addEventListener('click', handleSend);

  // End negotiation button trigger
  endNegotiationBtn.addEventListener('click', async () => {
    const confirmEnd = confirm(
      "Are you sure you want to end the negotiation?\n\nThis will freeze the conversation and automatically submit your transcript to the AI grader for scoring and evaluation."
    );

    if (!confirmEnd) return;

    disableInputArea();
    loadingOverlay.style.display = 'flex';

    try {
      const response = await fetch(`/api/sessions/${sessionId}/end`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        }
      });

      if (!response.ok) {
        throw new Error('Failed to generate final report.');
      }

      const report = await response.json();
      loadingOverlay.style.display = 'none';
      
      // Load current session updates (closedAt etc.)
      const sessionRes = await fetch(`/api/sessions/${sessionId}`);
      const sessionDataObj = await sessionRes.json();
      
      renderReport(report, sessionDataObj.session);

    } catch (error) {
      console.error(error);
      loadingOverlay.style.display = 'none';
      alert('Error finalizing negotiation: ' + error.message);
      enableInputArea();
    }
  });

  // Append a message to the chat view
  function appendMessageElement(role, senderName, text, timestamp) {
    const isUser = role === 'user';
    const messageDiv = document.createElement('div');
    messageDiv.className = `message ${isUser ? 'message-user' : 'message-bot'}`;

    const formattedTime = timestamp ? new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';

    messageDiv.innerHTML = `
      <div class="message-meta">${escapeHtml(senderName)} <span style="font-size: 0.65rem; color: var(--text-secondary); margin-left: 8px;">${formattedTime}</span></div>
      <div class="message-text">${escapeHtml(text).replace(/\n/g, '<br>')}</div>
    `;

    chatMessages.appendChild(messageDiv);
  }

  // Render evaluation report modal
  function renderReport(report, session) {
    document.getElementById('reportSimName').innerText = simulationData.name;
    document.getElementById('reportStudentMeta').innerText = `Student: ${session.studentName} | Completed: ${new Date(session.closedAt || new Date()).toLocaleDateString()}`;
    
    const scoreBadge = document.getElementById('reportScore');
    scoreBadge.innerText = `${report.grade} (${report.overallScore}%)`;

    document.getElementById('evalSummary').innerText = report.summary;
    document.getElementById('evalConcessions').innerText = report.concessionPatternAnalysis;
    document.getElementById('evalDetails').innerText = report.agreementDetails || 'No details provided.';

    // Strengths
    const strengthsContainer = document.getElementById('evalStrengths');
    strengthsContainer.innerHTML = report.strengths.map(s => `
      <div class="report-list-item strength-item">${escapeHtml(s)}</div>
    `).join('');

    // Weaknesses
    const weaknessesContainer = document.getElementById('evalWeaknesses');
    weaknessesContainer.innerHTML = report.weaknesses.map(w => `
      <div class="report-list-item weakness-item">${escapeHtml(w)}</div>
    `).join('');

    // Render Chat Transcript
    const transcriptContainer = document.getElementById('evalTranscript');
    if (transcriptContainer && session.chatHistory) {
      transcriptContainer.innerHTML = session.chatHistory.map(msg => {
        const isUser = msg.role === 'user';
        const senderName = isUser ? simulationData.userName : simulationData.botName;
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
    const tabButtons = document.querySelectorAll('.tab-btn');
    const tabContents = document.querySelectorAll('.tab-content');
    tabButtons.forEach(btn => btn.classList.remove('active'));
    tabContents.forEach(content => content.classList.remove('active'));
    tabButtons[0].classList.add('active');
    document.getElementById('summaryTab').classList.add('active');

    // Show report overlay
    reportOverlay.style.display = 'flex';
  }

  // Tab switching inside modal
  window.switchTab = function(event, tabId) {
    const tabButtons = document.querySelectorAll('.tab-btn');
    const tabContents = document.querySelectorAll('.tab-content');

    tabButtons.forEach(btn => btn.classList.remove('active'));
    tabContents.forEach(content => content.classList.remove('active'));

    event.currentTarget.classList.add('active');
    document.getElementById(tabId).classList.add('active');
  };

  // Helper utils
  function disableInputArea() {
    messageInput.disabled = true;
    sendMessageBtn.disabled = true;
  }

  function enableInputArea() {
    messageInput.disabled = false;
    sendMessageBtn.disabled = false;
  }

  function scrollToBottom() {
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  function escapeHtml(str) {
    if (!str) return '';
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }
});
