import { io, Socket } from 'socket.io-client';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || 'http://localhost:4000';

let socketInstance: Socket | null = null;

export function getSocket(token?: string, organizationId?: string): Socket {
  if (!socketInstance) {
    socketInstance = io(SOCKET_URL, {
      autoConnect: false,
      auth: { token, organizationId },
    });
  } else if (token || organizationId) {
    socketInstance.auth = { token, organizationId };
  }
  return socketInstance;
}
