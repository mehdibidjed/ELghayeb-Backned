const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

export async function fetchApi(path, options = {}) {
  const token = localStorage.getItem('elghayeb_token');
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers,
  };

  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
  });

  if (response.status === 401) {
    localStorage.removeItem('elghayeb_token');
    window.location.reload();
    throw new Error('Non autorisé');
  }

  if (response.status === 204) return null;
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.message || data.error || `Erreur ${response.status}`);
  }
  return data;
}

export const api = {
  login: (email, password) =>
    fetchApi('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  getMe: () => fetchApi('/api/auth/me'),
  getTodaySessions: () => fetchApi('/api/sessions?date=today'),
  getSession: (id) => fetchApi(`/api/sessions/${id}`),
  createSession: (data) =>
    fetchApi('/api/sessions', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  triggerAttendance: (sessionId) =>
    fetchApi(`/api/sessions/${sessionId}/attendance`, { method: 'POST' }),
  getAttendance: (sessionId) => fetchApi(`/api/sessions/${sessionId}/attendance`),
  correctAttendance: (attendanceId, status) =>
    fetchApi(`/api/attendance/${attendanceId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  startBehavior: (sessionId) =>
    fetchApi(`/api/sessions/${sessionId}/behavior/start`, { method: 'POST' }),
  stopBehavior: (sessionId) =>
    fetchApi(`/api/sessions/${sessionId}/behavior/stop`, { method: 'POST' }),
  getBehaviorStats: (sessionId) => fetchApi(`/api/sessions/${sessionId}/behavior`),
  getStudents: (groupId) => fetchApi(`/api/students${groupId ? `?groupId=${groupId}` : ''}`),
  getGroups: () => fetchApi('/api/groups'),
  createStudent: (data) =>
    fetchApi('/api/students', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  deleteStudent: (id) =>
    fetchApi(`/api/students/${id}`, {
      method: 'DELETE',
    }),
  enrollFaces: async (studentId, formData) => {
    const token = localStorage.getItem('elghayeb_token');
    const response = await fetch(`${API_URL}/api/students/${studentId}/faces`, {
      method: 'POST',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: formData,
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.message || data.error || 'Erreur lors de l’enrôlement');
    }
    return response.json();
  },
};
