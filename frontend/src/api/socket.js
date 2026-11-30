import { io } from 'socket.io-client';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';
let socket = null;

export function getSocket() {
  const token = localStorage.getItem('elghayeb_token');
  if (!socket && token) {
    socket = io(API_URL, {
      auth: { token },
      autoConnect: true,
      reconnection: true,
    });
  }
  return socket;
}

export function disconnectSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}
