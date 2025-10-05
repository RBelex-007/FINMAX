// Example in Express.js
import express from "express";
import fetch from "node-fetch";
import cors from "cors"; 
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';

// Move PORT definition to the top after imports
const PORT = process.env.PORT || 3000;

dotenv.config();

const app = express();
app.use(cors()); 
app.use(express.json());

/* Rate limiting middleware to prevent abuse
Uncomment the following lines to enable rate limiting

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100 // limit each IP to 100 requests per windowMs
});

app.use(limiter);

*/

const conversations = new Map();
const CONVERSATION_TIMEOUT = 24 * 60 * 60 * 1000; // 24 hours

function generateConversationId() {
  return `conv_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

const validateQuestion = (req, res, next) => {
  const { question } = req.body;
  if (!question || typeof question !== 'string' || question.trim().length === 0) {
    return res.status(400).json({ error: 'Please provide a valid financial question' });
  }
  if (question.length > 500) {
    return res.status(400).json({ error: 'Question length should not exceed 500 characters' });
  }
  next();
};

app.post("/financial-advice", validateQuestion, async (req, res) => {
  const { question, conversationId } = req.body;
  
  // Create or get conversation history
  let conversation;
  if (!conversationId) {
    // New conversation
    const newConversationId = generateConversationId();
    conversation = {
      id: newConversationId,
      messages: []
    };
    conversations.set(newConversationId, conversation);
  } else {
    // Existing conversation
    conversation = conversations.get(conversationId);
    if (!conversation) {
      return res.status(404).json({ error: 'Conversation not found' });
    }
  }

  // Add user's question to history
  conversation.messages.push({
    role: 'user',
    content: question,
    timestamp: new Date().toISOString()
  });

  // Create context-aware prompt
  const conversationContext = conversation.messages
    .map(msg => `${msg.role}: ${msg.content}`)
    .join('\n');

  const financialPrompt = `You are a professional financial advisor specializing in student finances.
    
    Conversation history:
    ${conversationContext}
    
    Consider the following student question: "${question}"
    
    Please provide advice that includes:
    1. Direct answer to the specific question
    2. Budgeting recommendations if applicable
    3. Money-saving tips for students
    4. Potential risks to consider
    5. Relevant financial resources or tools
    6. Action steps they can take immediately
    7. Financial goals they should consider setting
    
    Keep the response concise and student-friendly.
    Reference previous context when relevant.`;

  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{
        parts: [{ text: financialPrompt }]
      }]
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error('API Response Error:', response.status, errorText);
    return res.status(response.status).json({ 
      error: `API Error: ${response.status}`,
      details: errorText 
    });
  }

  const data = await response.json();
    
  if (data.error) {
    console.error('API Error:', data.error);
    return res.status(500).json({ error: 'API Error: ' + data.error.message });
  }

  if (!data.candidates?.[0]?.content?.parts?.[0]?.text) {
    console.error('Unexpected API response:', data);
    return res.status(500).json({ error: 'Invalid response structure from AI service' });
  }

  // Add AI response to history
  const aiResponse = data.candidates[0].content.parts[0].text;
  conversation.messages.push({
    role: 'assistant',
    content: aiResponse,
    timestamp: new Date().toISOString()
  });

  // Return both the response and conversation details
  res.json({
    conversationId: conversation.id,
    messages: conversation.messages,
    explanation: aiResponse
  });
});

// Add a health check endpoint
app.get("/health", (req, res) => {
  res.status(200).send("Server is running");
});

// Add models endpoint before app.listen()
app.get("/models", async (req, res) => {
  try {
    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models?key=AIzaSyCh1l8gChAisF6q-NxcuR2czZcjb5TQPI8",
      {
        headers: { "Content-Type": "application/json" }
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Models API Error:', response.status, errorText);
      return res.status(response.status).json({ 
        error: `API Error: ${response.status}`,
        details: errorText 
      });
    }

    const data = await response.json();
    console.log('Available models:', JSON.stringify(data, null, 2));
    res.json(data);
  } catch (error) {
    console.error('Server error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Add this before app.listen()
app.get("/example", (req, res) => {
  res.json({
    message: "Financial Advice API Usage Example",
    endpoint: "/financial-advice",
    method: "POST",
    exampleBody: {
      question: "How can I create a monthly budget as a college student?"
    },
    exampleCurl: `curl -X POST http://localhost:${PORT}/financial-advice \
      -H "Content-Type: application/json" \
      -d '{"question":"How can I create a monthly budget as a college student?"}'`
  });
});

// Add endpoint to get conversation history
app.get("/conversation/:conversationId", (req, res) => {
  const conversation = conversations.get(req.params.conversationId);
  if (!conversation) {
    return res.status(404).json({ error: 'Conversation not found' });
  }
  res.json(conversation);
});

// Cleanup old conversations periodically
setInterval(() => {
  const now = Date.now();
  for (const [id, conversation] of conversations.entries()) {
    const lastMessageTime = new Date(conversation.messages[conversation.messages.length - 1]?.timestamp || 0).getTime();
    if (now - lastMessageTime > CONVERSATION_TIMEOUT) {
      conversations.delete(id);
    }
  }
}, 60 * 60 * 1000); // Check every hour

// Update the port definition and logging
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
  console.log(`Check available models at: http://localhost:${PORT}/models`);
});
