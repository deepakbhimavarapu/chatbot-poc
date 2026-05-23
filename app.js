require('dotenv').config();
const express = require('express');
const axios = require('axios');
const fs = require('fs');
const path = require('path');

const app = express();
const port = process.env.PORT || 3000;

// Middleware
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/Simulation-templates', express.static(path.join(__dirname, 'Simulation-templates')));

// Database File Paths
const DATA_DIR = path.join(__dirname, 'data');
const SIMULATIONS_FILE = path.join(DATA_DIR, 'simulations.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');

// Ensure data directory and files exist
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR);
}
if (!fs.existsSync(SIMULATIONS_FILE)) {
  fs.writeFileSync(SIMULATIONS_FILE, JSON.stringify([]));
}
if (!fs.existsSync(SESSIONS_FILE)) {
  fs.writeFileSync(SESSIONS_FILE, JSON.stringify([]));
}

// Database Helpers
function readData(filePath) {
  try {
    const data = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(data);
  } catch (error) {
    console.error(`Error reading database file ${filePath}:`, error);
    return [];
  }
}

function writeData(filePath, data) {
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
    return true;
  } catch (error) {
    console.error(`Error writing database file ${filePath}:`, error);
    return false;
  }
}

// Get API Key and Model configuration
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

// Check API Key status on boot
if (!GEMINI_API_KEY || GEMINI_API_KEY === 'YOUR_GEMINI_API_KEY_HERE') {
  console.warn('⚠️  Warning: GEMINI_API_KEY is not set or using placeholder. Gemini calls will fail until configured.');
} else {
  console.log(`✅ Gemini API configured. Model: ${GEMINI_MODEL}`);
}

// ==========================================
// SIMULATIONS API
// ==========================================

// Get all simulations
app.get('/api/simulations', (req, res) => {
  const simulations = readData(SIMULATIONS_FILE);
  // Return simulations without exposing full prompts in lists (for security/neatness, but optional)
  res.json(simulations);
});

// Get specific simulation
app.get('/api/simulations/:id', (req, res) => {
  const simulations = readData(SIMULATIONS_FILE);
  const simulation = simulations.find(s => s.id === req.params.id);
  if (!simulation) {
    return res.status(404).json({ error: 'Simulation not found' });
  }
  res.json(simulation);
});

// Create new simulation
app.post('/api/simulations', (req, res) => {
  const { name, botName, botSubtitle, userName, greeting, systemPrompt, evaluationCriteria } = req.body;

  if (!name || !botName || !userName || !greeting || !systemPrompt) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  const simulations = readData(SIMULATIONS_FILE);
  const newSim = {
    id: `sim_${Date.now()}`,
    name,
    botName,
    botSubtitle: botSubtitle || '',
    userName,
    greeting,
    systemPrompt,
    evaluationCriteria: evaluationCriteria || 'Evaluate standard negotiation capabilities, planning, anchoring, concessions, and final agreement quality.',
    createdAt: new Date().toISOString()
  };

  simulations.push(newSim);
  writeData(SIMULATIONS_FILE, simulations);
  res.status(201).json(newSim);
});

// ==========================================
// SESSIONS API
// ==========================================

// Get all sessions (for admin review)
app.get('/api/sessions', (req, res) => {
  const sessions = readData(SESSIONS_FILE);
  const simulations = readData(SIMULATIONS_FILE);
  
  // Join with simulation names for display
  const result = sessions.map(sess => {
    const sim = simulations.find(s => s.id === sess.simId);
    return {
      ...sess,
      simName: sim ? sim.name : 'Unknown Simulation'
    };
  });
  
  res.json(result);
});

// Start session
app.post('/api/sessions/start', (req, res) => {
  const { simId, studentName, instructorName } = req.body;

  if (!simId || !studentName) {
    return res.status(400).json({ error: 'Missing required fields: simId, studentName' });
  }

  // Find simulation
  const simulations = readData(SIMULATIONS_FILE);
  const simulation = simulations.find(s => s.id === simId);
  if (!simulation) {
    return res.status(404).json({ error: 'Simulation not found' });
  }

  const sessions = readData(SESSIONS_FILE);
  const newSession = {
    id: `sess_${Date.now()}`,
    simId,
    studentName,
    instructorName: instructorName || '',
    chatHistory: [
      {
        role: 'model',
        text: simulation.greeting,
        timestamp: new Date().toISOString()
      }
    ],
    status: 'active',
    report: null,
    createdAt: new Date().toISOString()
  };

  sessions.push(newSession);
  writeData(SESSIONS_FILE, sessions);
  res.status(201).json(newSession);
});

// Get session details
app.get('/api/sessions/:id', (req, res) => {
  const sessions = readData(SESSIONS_FILE);
  const session = sessions.find(s => s.id === req.params.id);
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }

  const simulations = readData(SIMULATIONS_FILE);
  const simulation = simulations.find(s => s.id === session.simId);

  res.json({
    session,
    simulation: simulation ? { 
      name: simulation.name, 
      botName: simulation.botName, 
      botSubtitle: simulation.botSubtitle, 
      userName: simulation.userName,
      pdfPath: simulation.pdfPath
    } : null
  });
});

// Post a chat message
app.post('/api/sessions/:id/chat', async (req, res) => {
  const { message } = req.body;
  if (!message) {
    return res.status(400).json({ error: 'Message is required' });
  }

  const sessions = readData(SESSIONS_FILE);
  const sessionIndex = sessions.findIndex(s => s.id === req.params.id);
  if (sessionIndex === -1) {
    return res.status(404).json({ error: 'Session not found' });
  }

  const session = sessions[sessionIndex];
  if (session.status !== 'active') {
    return res.status(400).json({ error: 'This session has already ended.' });
  }

  // Find simulation settings
  const simulations = readData(SIMULATIONS_FILE);
  const simulation = simulations.find(s => s.id === session.simId);
  if (!simulation) {
    return res.status(404).json({ error: 'Simulation rules not found' });
  }

  // Push user message to history
  session.chatHistory.push({
    role: 'user',
    text: message,
    timestamp: new Date().toISOString()
  });

  // Call Gemini
  try {
    if (!GEMINI_API_KEY || GEMINI_API_KEY === 'YOUR_GEMINI_API_KEY_HERE') {
      throw new Error('Gemini API Key is not configured. Set GEMINI_API_KEY in your .env file.');
    }

    // Format chat history for Gemini API
    const contents = session.chatHistory.map(msg => ({
      role: msg.role === 'model' ? 'model' : 'user',
      parts: [{ text: msg.text }]
    }));

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;
    
    // Inject strict length and formatting constraints for a chat interface
    const conversationalPrompt = `${simulation.systemPrompt}\n\n` +
      `CRITICAL CONVERSATIONAL CONSTRAINT:\n` +
      `- You are chatting in a web messaging interface.\n` +
      `- Keep your responses concise, realistic, and conversational.\n` +
      `- STRICTLY limit your responses to a maximum of 2-4 sentences.\n` +
      `- Avoid writing long paragraphs, essays, or multiple arguments in a single turn.\n` +
      `- Focus on natural back-and-forth pacing. Negotiate one point at a time.`;

    const response = await axios.post(url, {
      contents: contents,
      systemInstruction: {
        parts: [{ text: conversationalPrompt }]
      }
    });

    // Extract text from response
    const botText = response.data.candidates[0].content.parts[0].text;

    // Push bot response to history
    session.chatHistory.push({
      role: 'model',
      text: botText,
      timestamp: new Date().toISOString()
    });

    sessions[sessionIndex] = session;
    writeData(SESSIONS_FILE, sessions);

    res.json({ reply: botText });
  } catch (error) {
    console.error('❌ Error communicating with Gemini API:', error.message);
    
    // Create a fallback mock response so the UI doesn't crash and user can still test the chat flow
    const fallbackText = `🤖 [API Offline Mode - Quota/Limit Reached] I received your message: "${message}". Naturally Cotton is processing your proposal. Because the Gemini API limit was reached, we can continue chatting in mock mode, or you can click 'End Negotiation & Grade' in the top right to generate your evaluation report scorecard.`;
    
    // Push bot response to history
    session.chatHistory.push({
      role: 'model',
      text: fallbackText,
      timestamp: new Date().toISOString()
    });

    sessions[sessionIndex] = session;
    writeData(SESSIONS_FILE, sessions);

    res.json({ reply: fallbackText });
  }
});

// End session and generate report
app.post('/api/sessions/:id/end', async (req, res) => {
  const sessions = readData(SESSIONS_FILE);
  const sessionIndex = sessions.findIndex(s => s.id === req.params.id);
  if (sessionIndex === -1) {
    return res.status(404).json({ error: 'Session not found' });
  }

  const session = sessions[sessionIndex];

  // Find simulation settings
  const simulations = readData(SIMULATIONS_FILE);
  const simulation = simulations.find(s => s.id === session.simId);
  if (!simulation) {
    return res.status(404).json({ error: 'Simulation configuration not found' });
  }

  // Compile conversation transcript using simulation character names for prompt alignment
  let transcript = '';
  session.chatHistory.forEach(msg => {
    const speaker = msg.role === 'model' ? simulation.botName : simulation.userName;
    transcript += `[${speaker}]: ${msg.text}\n\n`;
  });

  // Call Gemini with JSON schema to evaluate transcript
  try {
    if (!GEMINI_API_KEY || GEMINI_API_KEY === 'YOUR_GEMINI_API_KEY_HERE') {
      throw new Error('Gemini API Key is not configured. Set GEMINI_API_KEY in your .env file.');
    }

    const evaluationPrompt = `
      You are an expert negotiation instructor and executive coach. Analyze the following transcript of a negotiation roleplay simulation.
      Evaluate the student's performance against the following scenario context and evaluation guidelines.

      ---
      # STUDENT METADATA
      Student Name: ${session.studentName}
      Student Roleplay Character: ${simulation.userName}
      AI Roleplay Opponent: ${simulation.botName}

      # SCENARIO RULES & OBJECTIVES (For Reference)
      ${simulation.systemPrompt}

      # ADDITIONAL EVALUATION CRITERIA
      ${simulation.evaluationCriteria}

      # ROLEPLAY TRANSCRIPT
      ${transcript}
      ---

      Generate a comprehensive evaluation report. You must respond with a JSON object that adheres to the following JSON schema.
    `;

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;

    const response = await axios.post(url, {
      contents: [
        {
          role: 'user',
          parts: [{ text: evaluationPrompt }]
        }
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            grade: { 
              type: 'STRING', 
              description: 'A letter grade from A+ to F reflecting the student\'s overall negotiation performance.' 
            },
            overallScore: { 
              type: 'INTEGER', 
              description: 'An overall numeric score from 0 to 100.' 
            },
            summary: { 
              type: 'STRING', 
              description: 'A 2-3 sentence overview of the student\'s strategy, tone, and execution.' 
            },
            strengths: {
              type: 'ARRAY',
              items: { type: 'STRING' },
              description: 'List of specific strengths demonstrated by the student (e.g., strong anchoring, active listening, value creation).'
            },
            weaknesses: {
              type: 'ARRAY',
              items: { type: 'STRING' },
              description: 'List of specific areas where the student could improve or made tactical errors.'
            },
            concessionPatternAnalysis: { 
              type: 'STRING', 
              description: 'Analysis of the student\'s concession pattern (e.g. did they make tapering concessions? Did they request reciprocity? Did they give away their reservation price?).' 
            },
            agreementDetails: {
              type: 'STRING',
              description: 'Summary of the agreement reached (or details of the impasse if no deal was secured).'
            }
          },
          required: ['grade', 'overallScore', 'summary', 'strengths', 'weaknesses', 'concessionPatternAnalysis', 'agreementDetails']
        }
      }
    });

    const reportJsonText = response.data.candidates[0].content.parts[0].text;
    const reportData = JSON.parse(reportJsonText);

    // Save report and mark session as completed
    session.status = 'completed';
    session.report = reportData;
    session.closedAt = new Date().toISOString();

    sessions[sessionIndex] = session;
    writeData(SESSIONS_FILE, sessions);

    res.json(reportData);
  } catch (error) {
    console.error('❌ Error generating negotiation evaluation:', error.message);
    
    // Create a fallback mock report if the LLM call fails completely so the user gets a response
    const mockReport = {
      grade: 'B',
      overallScore: 80,
      summary: 'Evaluation could not be fully processed by the AI due to configuration errors. Below is a mock summary.',
      strengths: ['Completed the negotiation chat log successfully.', 'Demonstrated continuous interaction with the simulation bot.'],
      weaknesses: ['Gemini API key might need verification to get active analysis.'],
      concessionPatternAnalysis: 'Analysis failed due to API connectivity limitations.',
      agreementDetails: 'Session was closed successfully by student.'
    };

    session.status = 'completed';
    session.report = mockReport;
    session.closedAt = new Date().toISOString();
    
    sessions[sessionIndex] = session;
    writeData(SESSIONS_FILE, sessions);

    res.status(200).json(mockReport); // Return mock report with 200 so UI can still render
  }
});

// Start Server
app.listen(port, () => {
  console.log(`🚀 Server running on port ${port}`);
});
