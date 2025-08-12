import React, { useRef, useState, useEffect } from 'react';
import { io, Socket } from 'socket.io-client';
import { v4 as uuidv4 } from 'uuid';
import Peer from 'simple-peer';
import './App.css';

interface DrawingPoint {
  x: number;
  y: number;
}

interface DrawingEvent {
  type: 'draw-start' | 'draw-move' | 'draw-end';
  point?: DrawingPoint;
  color?: string;
  lineWidth?: number;
  tool?: 'pen' | 'eraser';
  userId: string;
  timestamp: number;
}

interface User {
  id: string;
  color: string;
  name: string;
}

interface ChatMessage {
  id: number;
  userId: string;
  userName: string;
  message: string;
  timestamp: number;
}

interface VideoPeer {
  peer: Peer.Instance;
  stream: MediaStream;
  userId: string;
}

function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [color, setColor] = useState('#000000');
  const [lineWidth, setLineWidth] = useState(2);
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');
  const [socket, setSocket] = useState<Socket | null>(null);
  const [roomId, setRoomId] = useState('');
  const [connectedUsers, setConnectedUsers] = useState<string[]>([]);
  const [isConnected, setIsConnected] = useState(false);
  const [users, setUsers] = useState<Map<string, User>>(new Map());
  const [currentUserId, setCurrentUserId] = useState<string>('');
  const [activeDrawer, setActiveDrawer] = useState<string>('');
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [newMessage, setNewMessage] = useState<string>('');
  const [showChat, setShowChat] = useState<boolean>(false);
  const [showVideo, setShowVideo] = useState<boolean>(false);
  const [isVideoOn, setIsVideoOn] = useState<boolean>(false);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [_videoPeers, _setVideoPeers] = useState<Map<string, VideoPeer>>(new Map());
  const chatMessagesRef = useRef<HTMLDivElement>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);

  // Generate a color for a user based on their ID
  const getUserColor = (userId: string): string => {
    const colors = [
      '#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4', '#FFEAA7',
      '#DDA0DD', '#98D8C8', '#F7DC6F', '#BB8FCE', '#85C1E9',
      '#F8C471', '#82E0AA', '#F1948A', '#85C1E9', '#D7BDE2'
    ];
    const index = userId.charCodeAt(0) % colors.length;
    return colors[index];
  };

  // Initialize socket connection
  useEffect(() => {
    const newSocket = io('http://localhost:3001');
    setSocket(newSocket);

    newSocket.on('connect', () => {
      setIsConnected(true);
      if (newSocket.id) {
        setCurrentUserId(newSocket.id);
        console.log('Connected to server with ID:', newSocket.id);
        
        // Add current user to users map
        setUsers(prev => {
          const newUsers = new Map(prev);
          newUsers.set(newSocket.id!, {
            id: newSocket.id!,
            color: getUserColor(newSocket.id!),
            name: `User ${newSocket.id!.substring(0, 4)}`
          });
          return newUsers;
        });
      }
    });

    newSocket.on('disconnect', () => {
      setIsConnected(false);
      console.log('Disconnected from server');
    });

    newSocket.on('connect_error', (error) => {
      console.error('Connection error:', error);
      setIsConnected(false);
    });

    newSocket.on('user-joined', (userId: string) => {
      console.log('User joined event received:', userId, 'Current socket ID:', newSocket.id);
      // Only add other users, not ourselves
      if (userId !== newSocket.id) {
        setConnectedUsers(prev => {
          // Only add if not already in the list
          if (!prev.includes(userId)) {
            console.log('Adding user to list:', userId);
            return [...prev, userId];
          }
          console.log('User already in list:', userId);
          return prev;
        });
        
        // Add new user to users map
        setUsers(prev => {
          const newUsers = new Map(prev);
          newUsers.set(userId, {
            id: userId,
            color: getUserColor(userId),
            name: `User ${userId.substring(0, 4)}`
          });
          return newUsers;
        });
      }
      console.log('User joined:', userId);
    });

    newSocket.on('user-left', (userId: string) => {
      console.log('User left event received:', userId);
      // Only remove other users, not ourselves
      if (userId !== newSocket.id) {
        setConnectedUsers(prev => prev.filter(id => id !== userId));
        
        // Remove user from users map
        setUsers(prev => {
          const newUsers = new Map(prev);
          newUsers.delete(userId);
          return newUsers;
        });
      }
      console.log('User left:', userId);
    });

    newSocket.on('drawing-history', (history: DrawingEvent[]) => {
      replayDrawingHistory(history);
    });

    newSocket.on('draw-start', (event: DrawingEvent) => {
      if (event.userId !== newSocket.id) {
        setActiveDrawer(event.userId);
        handleRemoteDrawStart(event);
      }
    });

    newSocket.on('draw-move', (event: DrawingEvent) => {
      if (event.userId !== newSocket.id) {
        setActiveDrawer(event.userId);
        handleRemoteDrawMove(event);
      }
    });

    newSocket.on('draw-end', (event: DrawingEvent) => {
      if (event.userId !== newSocket.id) {
        setActiveDrawer('');
        handleRemoteDrawEnd(event);
      }
    });

    newSocket.on('clear-canvas', () => {
      clearCanvas();
    });

    newSocket.on('chat-history', (messages: ChatMessage[]) => {
      setChatMessages(messages);
    });

    newSocket.on('new-message', (message: ChatMessage) => {
      setChatMessages(prev => [...prev, message]);
    });

    // WebRTC Signaling handlers
    newSocket.on('video-offer', (data) => {
      const { offer: _offer, fromUserId } = data;
      // Handle incoming video offer
      console.log('Received video offer from:', fromUserId);
    });

    newSocket.on('video-answer', (data) => {
      const { answer: _answer, fromUserId } = data;
      // Handle incoming video answer
      console.log('Received video answer from:', fromUserId);
    });

    newSocket.on('ice-candidate', (data) => {
      const { candidate: _candidate, fromUserId } = data;
      // Handle incoming ICE candidate
      console.log('Received ICE candidate from:', fromUserId);
    });

    newSocket.on('user-video-toggle', (data) => {
      const { userId, isVideoOn } = data;
      console.log(`User ${userId} ${isVideoOn ? 'turned on' : 'turned off'} video`);
    });

    // Add welcome message when joining a room
    newSocket.on('room-users', (users: string[]) => {
      console.log('Room users event received:', users, 'Current socket ID:', newSocket.id);
      // Set the initial user list (excluding current user)
      const otherUsers = users.filter(id => id !== newSocket.id);
      console.log('Setting connected users (excluding self):', otherUsers);
      setConnectedUsers(otherUsers);
      
      // Add all users to the users map
      setUsers(prev => {
        const newUsers = new Map(prev);
        users.forEach(userId => {
          if (!newUsers.has(userId)) {
            newUsers.set(userId, {
              id: userId,
              color: getUserColor(userId),
              name: `User ${userId.substring(0, 4)}`
            });
          }
        });
        return newUsers;
      });
      
      // Add welcome message if this is the first user
      if (otherUsers.length === 0) {
        const welcomeMessage: ChatMessage = {
          id: Date.now(),
          userId: 'system',
          userName: 'System',
          message: '🎉 Welcome to the drawing room! Start drawing and chatting with others.',
          timestamp: Date.now()
        };
        setChatMessages([welcomeMessage]);
      }
      
      console.log('Room users:', otherUsers);
    });

    return () => {
      newSocket.close();
    };
  }, []);

  // Set up canvas context when color or lineWidth changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }, [color, lineWidth]);

  const joinRoom = () => {
    if (!socket || !roomId.trim()) return;
    
    console.log('Joining room:', roomId);
    socket.emit('join-room', roomId);
    setConnectedUsers([]);
  };

  const createRoom = () => {
    const newRoomId = uuidv4().substring(0, 8);
    setRoomId(newRoomId);
  };

  const replayDrawingHistory = (history: DrawingEvent[]) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Clear canvas first
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Replay all drawing events
    history.forEach(event => {
      if (event.type === 'draw-start' && event.point && event.color && event.lineWidth && event.tool) {
        handleRemoteDrawStart(event);
      } else if (event.type === 'draw-move' && event.point) {
        handleRemoteDrawMove(event);
      } else if (event.type === 'draw-end') {
        handleRemoteDrawEnd(event);
      }
    });
  };

  const handleRemoteDrawStart = (event: DrawingEvent) => {
    const canvas = canvasRef.current;
    if (!canvas || !event.point) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Use the user's chosen color, not the assigned color
    const userColor = event.color || '#000000';

    // Set drawing properties based on remote user's tool
    if (event.tool === 'eraser') {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = (event.lineWidth || 2) * 2;
    } else {
      ctx.strokeStyle = userColor; // Use the user's chosen color
      ctx.lineWidth = event.lineWidth || 2;
    }

    ctx.beginPath();
    ctx.moveTo(event.point.x, event.point.y);
  };

  const handleRemoteDrawMove = (event: DrawingEvent) => {
    const canvas = canvasRef.current;
    if (!canvas || !event.point) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.lineTo(event.point.x, event.point.y);
    ctx.stroke();
  };

  const handleRemoteDrawEnd = (_event: DrawingEvent) => {
    // No action needed for draw end
  };

  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !socket || !roomId) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    setIsDrawing(true);
    
    // Set drawing properties based on tool
    if (tool === 'eraser') {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = lineWidth * 2;
    } else {
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
    }

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    ctx.beginPath();
    ctx.moveTo(x, y);

    // Emit draw start event
    socket.emit('draw-start', {
      roomId,
      point: { x, y },
      color,
      lineWidth,
      tool
    });
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isDrawing || !socket || !roomId) return;

    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    ctx.lineTo(x, y);
    ctx.stroke();

    // Emit draw move event
    socket.emit('draw-move', {
      roomId,
      point: { x, y }
    });
  };

  const stopDrawing = () => {
    if (!isDrawing || !socket || !roomId) return;
    
    setIsDrawing(false);
    
    // Emit draw end event
    socket.emit('draw-end', { roomId });
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas || !socket || !roomId) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Emit clear canvas event
    socket.emit('clear-canvas', roomId);
  };

  const sendMessage = () => {
    if (!socket || !roomId || !newMessage.trim()) return;
    
    const currentUser = users.get(currentUserId);
    const userName = currentUser?.name || `User ${currentUserId.substring(0, 4)}`;
    
    socket.emit('send-message', {
      roomId,
      message: newMessage.trim(),
      userName
    });
    
    setNewMessage('');
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    if (chatMessagesRef.current) {
      chatMessagesRef.current.scrollTop = chatMessagesRef.current.scrollHeight;
    }
  }, [chatMessages]);

  // Video functionality
  const startVideo = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: true, 
        audio: true 
      });
      setLocalStream(stream);
      setIsVideoOn(true);
      
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }

      // Notify other users that video is on
      if (socket && roomId) {
        socket.emit('video-toggle', { roomId, isVideoOn: true });
      }
    } catch (error) {
      console.error('Error accessing camera:', error);
      alert('Could not access camera. Please check permissions.');
    }
  };

  const stopVideo = () => {
    if (localStream) {
      localStream.getTracks().forEach(track => track.stop());
      setLocalStream(null);
      setIsVideoOn(false);
      
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = null;
      }

      // Notify other users that video is off
      if (socket && roomId) {
        socket.emit('video-toggle', { roomId, isVideoOn: false });
      }
    }
  };

  const toggleVideo = () => {
    if (isVideoOn) {
      stopVideo();
    } else {
      startVideo();
    }
  };

  return (
    <div className="App">
      <div className="connection-panel">
        <div className="connection-status">
          {isConnected ? '🟢 Connected to Server' : '🔴 Disconnected'}
        </div>
        
        <div className="room-controls">
          <input
            type="text"
            placeholder="Enter Room ID"
            value={roomId}
            onChange={(e) => setRoomId(e.target.value)}
            className="room-input"
          />
          <button onClick={joinRoom} className="join-btn" title="Join an existing room">
            🚀 Join Room
          </button>
          <button onClick={createRoom} className="create-btn" title="Create a new room">
            ✨ Create New Room
          </button>
        </div>

        {roomId && (
          <div className="room-info">
            <div style={{ marginBottom: '10px', fontSize: '18px', fontWeight: 'bold' }}>
              🎨 Drawing Room: {roomId}
            </div>
            <div style={{ marginBottom: '5px' }}>
              👥 Connected Users: {connectedUsers.length + 1}
            </div>
            <div style={{ fontSize: '12px', opacity: '0.8' }}>
              Your ID: {socket?.id?.substring(0, 8) || 'Not connected'}
            </div>
            <div className="user-list">
              <div style={{ marginBottom: '8px', fontWeight: 'bold', color: 'white' }}>
                👥 Active Users:
              </div>
              {Array.from(users.values()).map(user => (
                <div key={user.id} className="user-item">
                  <span 
                    className="user-color" 
                    style={{ backgroundColor: user.color }}
                  ></span>
                  <span className="user-name">
                    {user.id === currentUserId ? `${user.name} (You)` : user.name}
                    {activeDrawer === user.id && ' ✏️'}
                  </span>
                </div>
              ))}
            </div>
            {activeDrawer && activeDrawer !== currentUserId && (
              <div className="drawing-indicator">
                ✏️ {users.get(activeDrawer)?.name || 'Someone'} is drawing...
              </div>
            )}
          </div>
        )}
      </div>

      <div className="toolbar">
        <div className="tool-section">
          <button 
            className={tool === 'pen' ? 'active' : ''} 
            onClick={() => setTool('pen')}
          >
            ✏️ Pen
          </button>
          <button 
            className={tool === 'eraser' ? 'active' : ''} 
            onClick={() => setTool('eraser')}
          >
            🧽 Eraser
          </button>
        </div>

        <div className="tool-section">
          <label>
            Color:
            <input 
              type="color" 
              value={color} 
              onChange={(e) => setColor(e.target.value)}
            />
          </label>
        </div>

        <div className="tool-section">
          <label>
            Line Width:
            <input 
              type="range" 
              min="1" 
              max="20" 
              value={lineWidth} 
              onChange={(e) => setLineWidth(Number(e.target.value))}
            />
            {lineWidth}
          </label>
        </div>

        <div className="tool-section">
          <button onClick={clearCanvas}>
            🧹 Clear Canvas
          </button>
        </div>

        {roomId && (
          <div className="tool-section">
            <button 
              onClick={() => setShowChat(!showChat)}
              className={showChat ? 'active' : ''}
            >
              💬 Chat
            </button>
          </div>
        )}

        {roomId && (
          <div className="tool-section">
            <button 
              onClick={toggleVideo}
              className={isVideoOn ? 'active' : ''}
            >
              {isVideoOn ? '📹 Video On' : '📹 Video Off'}
            </button>
          </div>
        )}

        {roomId && (
          <div className="tool-section">
            <button 
              onClick={() => setShowVideo(!showVideo)}
              className={showVideo ? 'active' : ''}
            >
              {showVideo ? '👥 Hide Video' : '👥 Show Video'}
            </button>
          </div>
        )}
      </div>

      <div className="main-content">
        <canvas
          ref={canvasRef}
          width={800}
          height={600}
          onMouseDown={startDrawing}
          onMouseMove={draw}
          onMouseUp={stopDrawing}
          onMouseLeave={stopDrawing}
          style={{
            border: '1px solid #ccc',
            cursor: 'crosshair'
          }}
        />
        
        {roomId && (
          <div className={`chat-panel ${showChat ? 'show' : ''}`}>
            <div className="chat-header">
              <h3>💬 Chat</h3>
              <button 
                className="chat-toggle"
                onClick={() => setShowChat(!showChat)}
              >
                {showChat ? '✕' : '💬'}
              </button>
            </div>
            
            {showChat && (
              <>
                <div className="chat-messages" ref={chatMessagesRef}>
                  {chatMessages.length === 0 ? (
                    <div style={{ 
                      textAlign: 'center', 
                      color: '#666', 
                      padding: '40px 20px',
                      fontStyle: 'italic'
                    }}>
                      💬 No messages yet. Start the conversation!
                    </div>
                  ) : (
                    chatMessages.map((msg) => (
                      <div 
                        key={msg.id} 
                        className={`chat-message ${
                          msg.userId === currentUserId ? 'own-message' : 
                          msg.userId === 'system' ? 'system-message' : ''
                        }`}
                      >
                        {msg.userId !== 'system' && (
                          <div className="message-header">
                            <span className="message-user">
                              {msg.userId === currentUserId ? 'You' : msg.userName}
                            </span>
                            <span className="message-time">
                              {new Date(msg.timestamp).toLocaleTimeString()}
                            </span>
                          </div>
                        )}
                        <div className="message-content">
                          {msg.message}
                        </div>
                      </div>
                    ))
                  )}
                </div>
                
                <div className="chat-input">
                  <input
                    type="text"
                    value={newMessage}
                    onChange={(e) => setNewMessage(e.target.value)}
                    onKeyPress={handleKeyPress}
                    placeholder="Type a message..."
                    className="message-input"
                  />
                  <button 
                    onClick={sendMessage}
                    className="send-button"
                    disabled={!newMessage.trim()}
                  >
                    Send
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {roomId && showVideo && (
          <div className="video-panel">
            <div className="video-header">
              <h3>📹 Video Call</h3>
              <button 
                className="video-toggle"
                onClick={() => setShowVideo(false)}
              >
                ✕
              </button>
            </div>
            
            <div className="video-container">
              <div className="video-grid">
                <div className="video-item">
                  <video
                    ref={localVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className="video-element"
                  />
                  <div className="video-label">You</div>
                </div>
                
                <div className="video-item">
                  <video
                    ref={remoteVideoRef}
                    autoPlay
                    playsInline
                    className="video-element"
                  />
                  <div className="video-label">Remote User</div>
                </div>
              </div>
              
              <div className="video-controls">
                <button 
                  onClick={toggleVideo}
                  className={`video-control-btn ${isVideoOn ? 'active' : ''}`}
                >
                  {isVideoOn ? '📹 Turn Off' : '📹 Turn On'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default App; 