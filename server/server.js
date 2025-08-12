import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';

const app = express();
const server = createServer(app);
const io = new Server(server, {
  cors: {
    origin: ["http://localhost:3000", "http://localhost:5173"], // Allow both Vite ports
    methods: ["GET", "POST"]
  }
});

app.use(cors());
app.use(express.json());

// Store active rooms and their drawing data
const rooms = new Map();

// Store chat messages for each room
const chatMessages = new Map();

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  // Join a room
  socket.on('join-room', (roomId) => {
    socket.join(roomId);
    console.log(`User ${socket.id} joined room ${roomId}`);
    
    // Initialize room if it doesn't exist
    if (!rooms.has(roomId)) {
      rooms.set(roomId, {
        users: new Set(),
        drawingHistory: []
      });
    }
    
    // Initialize chat messages for the room if it doesn't exist
    if (!chatMessages.has(roomId)) {
      chatMessages.set(roomId, []);
    }
    
    const room = rooms.get(roomId);
    
    // Only add user if not already in the room
    if (!room.users.has(socket.id)) {
      room.users.add(socket.id);
      
      // Send current drawing history to new user
      socket.emit('drawing-history', room.drawingHistory);
      
      // Send current chat messages to new user
      socket.emit('chat-history', chatMessages.get(roomId) || []);
      
      // Send current users list to the new user
      const currentUsers = Array.from(room.users);
      socket.emit('room-users', currentUsers);
      
      // Notify all users in the room about the new user
      io.to(roomId).emit('user-joined', socket.id);
      
      console.log(`Room ${roomId} now has ${room.users.size} users`);
    } else {
      console.log(`User ${socket.id} already in room ${roomId}`);
    }
  });

  // Handle drawing events
  socket.on('draw-start', (data) => {
    const { roomId, point, color, lineWidth, tool } = data;
    const drawingEvent = {
      type: 'draw-start',
      point,
      color,
      lineWidth,
      tool,
      userId: socket.id,
      timestamp: Date.now()
    };
    
    if (rooms.has(roomId)) {
      rooms.get(roomId).drawingHistory.push(drawingEvent);
    }
    
    socket.to(roomId).emit('draw-start', drawingEvent);
  });

  socket.on('draw-move', (data) => {
    const { roomId, point } = data;
    const drawingEvent = {
      type: 'draw-move',
      point,
      userId: socket.id,
      timestamp: Date.now()
    };
    
    if (rooms.has(roomId)) {
      rooms.get(roomId).drawingHistory.push(drawingEvent);
    }
    
    socket.to(roomId).emit('draw-move', drawingEvent);
  });

  socket.on('draw-end', (data) => {
    const { roomId } = data;
    const drawingEvent = {
      type: 'draw-end',
      userId: socket.id,
      timestamp: Date.now()
    };
    
    if (rooms.has(roomId)) {
      rooms.get(roomId).drawingHistory.push(drawingEvent);
    }
    
    socket.to(roomId).emit('draw-end', drawingEvent);
  });

  // Handle clear canvas
  socket.on('clear-canvas', (roomId) => {
    if (rooms.has(roomId)) {
      rooms.get(roomId).drawingHistory = [];
    }
    socket.to(roomId).emit('clear-canvas');
  });

  // Handle chat messages
  socket.on('send-message', (data) => {
    const { roomId, message, userName } = data;
    const chatMessage = {
      id: Date.now() + Math.random(),
      userId: socket.id,
      userName: userName || `User ${socket.id.substring(0, 4)}`,
      message,
      timestamp: Date.now()
    };
    
    if (chatMessages.has(roomId)) {
      chatMessages.get(roomId).push(chatMessage);
    }
    
    io.to(roomId).emit('new-message', chatMessage);
  });

  // WebRTC Signaling
  socket.on('video-offer', (data) => {
    const { roomId, offer, targetUserId } = data;
    socket.to(roomId).emit('video-offer', { offer, fromUserId: socket.id });
  });

  socket.on('video-answer', (data) => {
    const { roomId, answer, targetUserId } = data;
    socket.to(roomId).emit('video-answer', { answer, fromUserId: socket.id });
  });

  socket.on('ice-candidate', (data) => {
    const { roomId, candidate, targetUserId } = data;
    socket.to(roomId).emit('ice-candidate', { candidate, fromUserId: socket.id });
  });

  socket.on('video-toggle', (data) => {
    const { roomId, isVideoOn } = data;
    socket.to(roomId).emit('user-video-toggle', { userId: socket.id, isVideoOn });
  });

  // Handle disconnection
  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);
    
    // Remove user from all rooms they were in
    for (const [roomId, room] of rooms.entries()) {
      if (room.users.has(socket.id)) {
        room.users.delete(socket.id);
        socket.to(roomId).emit('user-left', socket.id);
        
        // Clean up empty rooms
        if (room.users.size === 0) {
          rooms.delete(roomId);
        }
      }
    }
  });
});

const PORT = process.env.PORT || 3001;

server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
}); 