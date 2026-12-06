import React, { useState, useEffect } from 'react';
import { api } from './api/client';
import { getSocket, disconnectSocket } from './api/socket';
import AssistantPanel from './components/AssistantPanel';

export default function App() {
  const [token, setToken] = useState(localStorage.getItem('elghayeb_token'));
  const [user, setUser] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [currentSession, setCurrentSession] = useState(null);
  const [attendanceData, setAttendanceData] = useState({ rows: [], summary: { present: 0, absent: 0, review: 0 } });
  const [calling, setCalling] = useState(false);
  const [callStage, setCallStage] = useState('');
  const [behaviorActive, setBehaviorActive] = useState(false);
  const [behaviorHistory, setBehaviorHistory] = useState([]);
  const [deviceOnline, setDeviceOnline] = useState(true);
  const [deviceRssi, setDeviceRssi] = useState(-58);
  const [showLiveStream, setShowLiveStream] = useState(false);

  // Tabs navigation: 'sessions' | 'students'
  const [currentTab, setCurrentTab] = useState('sessions');

  // Students management state
  const [studentsList, setStudentsList] = useState([]);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newMatricule, setNewMatricule] = useState('');
  const [newGroupId, setNewGroupId] = useState(1);
  const [selectedPhoto, setSelectedPhoto] = useState(null);
  const [savingStudent, setSavingStudent] = useState(false);
  const [addError, setAddError] = useState('');

  // New session modal state
  const [showSessionModal, setShowSessionModal] = useState(false);
  const [newSubject, setNewSubject] = useState('');
  const [newStartTime, setNewStartTime] = useState('08:00');
  const [newEndTime, setNewEndTime] = useState('09:30');
  const [savingSession, setSavingSession] = useState(false);
  const [sessionError, setSessionError] = useState('');

  // Login form state
  const [email, setEmail] = useState('prof@elghayeb.local');
  const [password, setPassword] = useState('prof12345');
  const [loginError, setLoginError] = useState('');

  // 1. Initial Load & Auth
  useEffect(() => {
    if (!token) return;
    api.getMe()
      .then((res) => {
        setUser(res.user);
        loadSessions();
        loadStudents();
      })
      .catch(() => handleLogout());
  }, [token]);

  const loadSessions = async () => {
    try {
      const data = await api.getTodaySessions();
      setSessions(data);
      if (data.length > 0) {
        selectSession(data[0]);
      }
    } catch (err) {
      console.error('Failed to load sessions', err);
    }
  };

  const selectSession = async (s) => {
    setCurrentSession(s);
    setDeviceOnline(s.device?.online ?? true);
    setBehaviorActive(s.behaviorActive ?? false);
    if (s.device?.info?.rssi) setDeviceRssi(s.device.info.rssi);
    try {
      const att = await api.getAttendance(s.id);
      setAttendanceData(att);
      const bData = await api.getBehaviorStats(s.id);
      if (bData?.series && bData.series.length > 0) {
        setBehaviorHistory(bData.series.map((item) => Math.round(item.attentivePct ?? 0)));
      } else {
        setBehaviorHistory([]);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const loadStudents = async () => {
    setLoadingStudents(true);
    try {
      const data = await api.getStudents(currentSession?.groupId || 1);
      setStudentsList(data);
    } catch (err) {
      console.error('Failed to load students', err);
    } finally {
      setLoadingStudents(false);
    }
  };

  // 2. Realtime Socket.IO Listeners
  useEffect(() => {
    if (!token || !currentSession) return;
    const socket = getSocket();
    if (!socket) return;

    socket.emitWithAck('session:join', currentSession.id).catch(console.error);

    const onProgress = (data) => {
      setCalling(true);
      setCallStage(data.stage || 'Traitement');
    };

    const onDone = (res) => {
      setCalling(false);
      setCallStage('');
      api.getAttendance(currentSession.id).then(setAttendanceData);
      loadStudents();
    };

    const onDeviceStatus = (d) => {
      if (currentSession?.device && d.deviceId === currentSession.device.id) {
        setDeviceOnline(d.online);
        if (d.info?.rssi) setDeviceRssi(d.info.rssi);
      }
    };

    const onBehaviorUpdate = (b) => {
      if (b.sessionId && currentSession?.id && b.sessionId !== currentSession.id) return;
      const pct = b.stats?.attentivePct ?? b.stats?.attentive_pct ?? b.frame?.attentivePct;
      if (pct !== undefined && pct !== null) {
        setBehaviorHistory((prev) => [...prev.slice(-15), Math.round(pct)]);
      }
    };

    socket.on('attendance:progress', onProgress);
    socket.on('attendance:done', onDone);
    socket.on('device:status', onDeviceStatus);
    socket.on('behavior:update', onBehaviorUpdate);

    return () => {
      socket.off('attendance:progress', onProgress);
      socket.off('attendance:done', onDone);
      socket.off('device:status', onDeviceStatus);
      socket.off('behavior:update', onBehaviorUpdate);
    };
  }, [token, currentSession]);

  // Auth Handlers
  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginError('');
    try {
      const res = await api.login(email, password);
      localStorage.setItem('elghayeb_token', res.token);
      setToken(res.token);
      setUser(res.user);
    } catch (err) {
      setLoginError(err.message);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('elghayeb_token');
    disconnectSocket();
    setToken(null);
    setUser(null);
    setCurrentSession(null);
  };

  const handleCreateSession = async (e) => {
    e.preventDefault();
    setSavingSession(true);
    setSessionError('');
    try {
      const today = new Date();
      const yyyy = today.getFullYear();
      const mm = String(today.getMonth() + 1).padStart(2, '0');
      const dd = String(today.getDate()).padStart(2, '0');
      const startsAt = new Date(`${yyyy}-${mm}-${dd}T${newStartTime}:00`);
      const endsAt = new Date(`${yyyy}-${mm}-${dd}T${newEndTime}:00`);

      const created = await api.createSession({
        groupId: currentSession?.groupId || 1,
        roomId: currentSession?.roomId || 1,
        subject: newSubject.trim() || "Nouvelle séance",
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
      });

      const updated = await api.getTodaySessions();
      setSessions(updated);
      const found = updated.find((s) => s.id === created.id) || created;
      await selectSession(found);
      setNewSubject('');
      setShowSessionModal(false);
    } catch (err) {
      setSessionError(err.message);
    } finally {
      setSavingSession(false);
    }
  };

  // Actions
  const handleTriggerCall = async () => {
    if (!currentSession || calling) return;
    setCalling(true);
    setCallStage('Rotation et Déclenchement');
    try {
      await api.triggerAttendance(currentSession.id);
    } catch (err) {
      alert(`Erreur: ${err.message}`);
      setCalling(false);
      setCallStage('');
    }
  };

  const handleManualStatusChange = async (attendanceId, newStatus) => {
    try {
      await api.correctAttendance(attendanceId, newStatus);
      const updated = await api.getAttendance(currentSession.id);
      setAttendanceData(updated);
    } catch (err) {
      alert(`Erreur de modification: ${err.message}`);
    }
  };

  const toggleBehavior = async () => {
    if (!currentSession) return;
    try {
      if (behaviorActive) {
        await api.stopBehavior(currentSession.id);
        setBehaviorActive(false);
      } else {
        await api.startBehavior(currentSession.id);
        setBehaviorActive(true);
      }
    } catch (err) {
      alert(`Erreur comportement: ${err.message}`);
    }
  };

  // Student Management Handlers
  const handleAddStudent = async (e) => {
    e.preventDefault();
    if (!newName.trim() || !newMatricule.trim()) return;
    setSavingStudent(true);
    setAddError('');
    try {
      const student = await api.createStudent({
        name: newName.trim(),
        matricule: newMatricule.trim(),
        groupId: Number(newGroupId) || currentSession?.groupId || 1,
      });

      if (selectedPhoto) {
        const formData = new FormData();
        formData.append('photos', selectedPhoto);
        try {
          await api.enrollFaces(student.id, formData);
        } catch (err) {
          // Photo refused: undo the creation so the same matricule can be retried.
          await api.deleteStudent(student.id).catch(() => {});
          throw err;
        }
      }

      setNewName('');
      setNewMatricule('');
      setSelectedPhoto(null);
      setShowAddModal(false);
      await loadStudents();
      if (currentSession) {
        api.getAttendance(currentSession.id).then(setAttendanceData);
      }
    } catch (err) {
      setAddError(err.message);
    } finally {
      setSavingStudent(false);
    }
  };

  const handleDeleteStudent = async (id) => {
    if (!window.confirm('Voulez-vous vraiment supprimer cet étudiant ?')) return;
    try {
      await api.deleteStudent(id);
      await loadStudents();
      if (currentSession) {
        api.getAttendance(currentSession.id).then(setAttendanceData);
      }
    } catch (err) {
      alert(`Erreur: ${err.message}`);
    }
  };

  const handleUploadFace = async (studentId, file) => {
    if (!file) return;
    try {
      const formData = new FormData();
      formData.append('photos', file);
      await api.enrollFaces(studentId, formData);
      await loadStudents();
      alert('Photo et vecteur ArcFace enregistrés avec succès !');
    } catch (err) {
      alert(`Erreur: ${err.message}`);
    }
  };

  // Unauthenticated View
  if (!token) {
    return (
      <div style={styles.loginContainer}>
        <div style={styles.loginCard}>
          <div style={{ textAlign: 'center', marginBottom: 24 }}>
            <span style={styles.logoBadge}>PROJET DE FIN D'ÉTUDES</span>
            <h1 style={{ fontSize: 26, fontWeight: 700, color: '#38bdf8', marginTop: 8 }}>El Ghayeb</h1>
            <p style={{ color: '#94a3b8', fontSize: 14 }}>Plateforme Enseignant & Administration</p>
          </div>

          {loginError && <div style={styles.errorBox}>{loginError}</div>}

          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div>
              <label style={styles.label}>Adresse Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                style={styles.input}
                required
              />
            </div>
            <div>
              <label style={styles.label}>Mot de passe</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={styles.input}
                required
              />
            </div>
            <button type="submit" style={styles.primaryButton}>
              Se connecter
            </button>
          </form>
        </div>
      </div>
    );
  }

  const { present = 0, absent = 0, review = 0 } = attendanceData.summary || {};

  return (
    <div style={styles.appContainer}>
      {/* Top Navbar */}
      <header style={styles.header}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div style={styles.logo}>El Ghayeb</div>
          <span style={{ color: '#475569' }}>|</span>
          <nav style={{ display: 'flex', gap: 20, fontSize: 14 }}>
            <span
              onClick={() => setCurrentTab('sessions')}
              style={{
                color: currentTab === 'sessions' ? '#38bdf8' : '#94a3b8',
                fontWeight: currentTab === 'sessions' ? 600 : 400,
                cursor: 'pointer',
                borderBottom: currentTab === 'sessions' ? '2px solid #38bdf8' : 'none',
                paddingBottom: 4
              }}
            >
              📅 Mes séances
            </span>
            <span
              onClick={() => { setCurrentTab('students'); loadStudents(); }}
              style={{
                color: currentTab === 'students' ? '#38bdf8' : '#94a3b8',
                fontWeight: currentTab === 'students' ? 600 : 400,
                cursor: 'pointer',
                borderBottom: currentTab === 'students' ? '2px solid #38bdf8' : 'none',
                paddingBottom: 4
              }}
            >
              👥 Étudiants
            </span>
          </nav>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          {(user?.name || user?.teacher?.name) && (
            <span style={{ fontSize: 14, color: '#cbd5e1' }}>
              {user?.name || user?.teacher?.name} ({user?.role || user?.teacher?.role || 'TEACHER'})
            </span>
          )}
          <button onClick={handleLogout} style={styles.logoutBtn}>Déconnexion</button>
        </div>
      </header>

      {/* Main Content */}
      <main style={styles.main}>
        {currentTab === 'sessions' ? (
          <>
            {/* Session Banner */}
            <div style={styles.banner}>
              <div>
                <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 6 }}>
                  {currentSession?.group?.name || 'GL5 · Groupe 2'} · Salle {currentSession?.room?.name || 'S12'}
                </h1>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <p style={{ color: '#94a3b8', fontSize: 14, margin: 0 }}>
                    {currentSession?.startsAt && currentSession?.endsAt
                      ? `${new Date(currentSession.startsAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} – ${new Date(currentSession.endsAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
                      : '08:00 – 09:30'}{' '}
                    · {currentSession?.subject || "Cours d'Ingénierie Logicielle"}
                  </p>
                  {sessions.length > 1 && (
                    <select
                      value={currentSession?.id || ''}
                      onChange={(e) => {
                        const chosen = sessions.find((s) => s.id === Number(e.target.value));
                        if (chosen) selectSession(chosen);
                      }}
                      style={{
                        backgroundColor: '#1e293b',
                        color: '#e2e8f0',
                        border: '1px solid #334155',
                        borderRadius: 6,
                        padding: '4px 10px',
                        fontSize: 13,
                        cursor: 'pointer'
                      }}
                    >
                      {sessions.map((s) => (
                        <option key={s.id} value={s.id}>
                          #{s.id} · {s.subject || 'Séance'} ({new Date(s.startsAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })})
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              <div style={styles.devicePill}>
                <span style={{ ...styles.statusDot, backgroundColor: deviceOnline ? '#10b981' : '#ef4444' }} />
                <span>Nœud Pi Zero / ESP32 {deviceOnline ? 'en ligne' : 'hors ligne'} · {deviceRssi} dBm</span>
              </div>
            </div>

            {/* Action Controls Bar */}
            <div style={{ ...styles.actionsBar, flexWrap: 'wrap' }}>
              <button
                onClick={handleTriggerCall}
                disabled={calling || !deviceOnline}
                style={{
                  ...styles.callBtn,
                  opacity: calling || !deviceOnline ? 0.7 : 1,
                  backgroundColor: calling ? '#d97706' : '#10b981'
                }}
              >
                {calling ? `⏳ Appel en cours (${callStage})...` : '▶ Lancer l’appel'}
              </button>

              <button
                onClick={() => setShowLiveStream(!showLiveStream)}
                style={{
                  ...styles.callBtn,
                  backgroundColor: showLiveStream ? '#0284c7' : '#334155',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8
                }}
              >
                📹 {showLiveStream ? 'Masquer la caméra' : 'Flux Caméra Pi Zero HD'}
              </button>

              <div style={styles.toggleGroup}>
                <span style={{ fontSize: 14, color: '#cbd5e1' }}>Suivi du comportement</span>
                <button
                  onClick={toggleBehavior}
                  style={{
                    ...styles.switch,
                    backgroundColor: behaviorActive ? '#10b981' : '#334155'
                  }}
                >
                  <div style={{
                    ...styles.switchKnob,
                    transform: behaviorActive ? 'translateX(20px)' : 'translateX(0)'
                  }} />
                </button>
              </div>

              <button
                onClick={() => { setSessionError(''); setShowSessionModal(true); }}
                style={{ ...styles.exportBtn, backgroundColor: '#7c3aed', color: '#fff', border: 'none', fontWeight: 600 }}
              >
                + حصة جديدة (Nouvelle séance)
              </button>

              <button
                onClick={() => { setCurrentTab('students'); setShowAddModal(true); }}
                style={{ ...styles.callBtn, backgroundColor: '#0284c7', color: '#fff' }}
              >
                + Ajouter Étudiant
              </button>
            </div>

            {/* Live Camera Feed Card */}
            {showLiveStream && (
              <div style={{ backgroundColor: '#1e293b', border: '1px solid #0284c7', borderRadius: 10, padding: 18, marginBottom: 24, boxShadow: '0 8px 24px rgba(0,0,0,0.4)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', backgroundColor: '#10b981' }} />
                    <span style={{ fontWeight: 600, color: '#38bdf8', fontSize: 15 }}>البث المباشر - Raspberry Pi Zero W (1280x720 HD @ 30 FPS)</span>
                  </div>
                  <a
                    href="http://houssem.local:8080"
                    target="_blank"
                    rel="noreferrer"
                    style={{ fontSize: 13, color: '#38bdf8', textDecoration: 'none', backgroundColor: '#0f172a', padding: '6px 12px', borderRadius: 6, border: '1px solid #334155' }}
                  >
                    فتح نافذة مستقلة ↗
                  </a>
                </div>
                <div style={{ borderRadius: 8, overflow: 'hidden', backgroundColor: '#000', maxHeight: 520, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
                  <img
                    src="http://houssem.local:8080/stream.mjpg"
                    alt="Pi Zero Live Stream"
                    style={{ maxWidth: '100%', maxHeight: 520, height: 'auto', display: 'block' }}
                  />
                </div>
              </div>
            )}

            {/* Counters Grid */}
            <div style={styles.countersGrid}>
              <div style={{ ...styles.counterCard, borderLeftColor: '#10b981' }}>
                <div style={{ fontSize: 28, fontWeight: 700, color: '#10b981' }}>{present}</div>
                <div style={{ fontSize: 13, color: '#94a3b8' }}>présents</div>
              </div>
              <div style={{ ...styles.counterCard, borderLeftColor: '#ef4444' }}>
                <div style={{ fontSize: 28, fontWeight: 700, color: '#ef4444' }}>{absent}</div>
                <div style={{ fontSize: 13, color: '#94a3b8' }}>absents</div>
              </div>
              <div style={{ ...styles.counterCard, borderLeftColor: '#f59e0b' }}>
                <div style={{ fontSize: 28, fontWeight: 700, color: '#f59e0b' }}>{review}</div>
                <div style={{ fontSize: 13, color: '#94a3b8' }}>à vérifier</div>
              </div>
            </div>

            {/* Main Split Grid */}
            <div style={styles.splitGrid}>
              {/* Attendance Table */}
              <div style={styles.tableCard}>
                <div style={{ padding: '16px 20px', borderBottom: '1px solid #334155', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h3 style={{ fontSize: 16, fontWeight: 600 }}>Liste des étudiants ({attendanceData.rows.length})</h3>
                  <span style={{ fontSize: 12, color: '#94a3b8' }}>Cliquez sur [P], [A], [?] pour corriger manuellement</span>
                </div>
                <div style={{ overflowX: 'auto' }}>
                <table style={styles.table}>
                  <thead>
                    <tr style={{ textAlign: 'left', borderBottom: '1px solid #334155', color: '#94a3b8', fontSize: 13 }}>
                      <th style={{ padding: '10px 8px' }}>Étudiant</th>
                      <th style={{ padding: '10px 6px' }}>Matricule</th>
                      <th style={{ padding: '10px 6px' }}>Statut</th>
                      <th style={{ padding: '10px 6px' }}>Confiance</th>
                      <th style={{ padding: '10px 8px', textAlign: 'right' }}>Correction</th>
                    </tr>
                  </thead>
                  <tbody>
                    {attendanceData.rows.map((row) => {
                      const status = row.attendance?.status || 'NON_MARQUÉ';
                      const isPresent = status === 'PRESENT';
                      const isAbsent = status === 'ABSENT';
                      const isReview = status === 'REVIEW';

                      return (
                        <tr key={row.student.id} style={{ borderBottom: '1px solid #1e293b' }}>
                          <td style={{ padding: '10px 8px', display: 'flex', alignItems: 'center', gap: 8 }}>
                            <div style={{
                              width: 28,
                              height: 28,
                              flexShrink: 0,
                              borderRadius: '50%',
                              backgroundColor: '#334155',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontWeight: 600,
                              fontSize: 12,
                              color: '#38bdf8'
                            }}>
                              {row.student.name.charAt(0)}
                            </div>
                            <span title={row.student.name} style={{ fontWeight: 500, fontSize: 13, maxWidth: 115, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.student.name}</span>
                          </td>
                          <td style={{ padding: '10px 6px', color: '#94a3b8', fontSize: 12, whiteSpace: 'nowrap' }}>
                            {row.student.matricule}
                          </td>
                          <td style={{ padding: '10px 6px', whiteSpace: 'nowrap' }}>
                            <span style={{
                              ...styles.badge,
                              backgroundColor: isPresent ? '#064e3b' : isAbsent ? '#7f1d1d' : isReview ? '#78350f' : '#334155',
                              color: isPresent ? '#34d399' : isAbsent ? '#f87171' : isReview ? '#fbbf24' : '#94a3b8',
                            }}>
                              {status === 'PRESENT' ? 'Présent' : status === 'ABSENT' ? 'Absent' : status === 'REVIEW' ? 'À vérifier' : 'Non marqué'}
                            </span>
                          </td>
                          <td style={{ padding: '10px 6px', color: '#cbd5e1', fontSize: 13, whiteSpace: 'nowrap' }}>
                            {row.attendance?.confidence ? `${Math.round(row.attendance.confidence * 100)}%` : '—'}
                          </td>
                          <td style={{ padding: '10px 8px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                            <div style={{ display: 'inline-flex', gap: 4 }}>
                              <button
                                onClick={() => handleManualStatusChange(row.attendance?.id, 'PRESENT')}
                                style={{
                                  padding: '4px 8px',
                                  borderRadius: 4,
                                  border: 'none',
                                  fontSize: 12,
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  backgroundColor: isPresent ? '#10b981' : '#1e293b',
                                  color: isPresent ? '#fff' : '#94a3b8'
                                }}
                              >
                                P
                              </button>
                              <button
                                onClick={() => handleManualStatusChange(row.attendance?.id, 'ABSENT')}
                                style={{
                                  padding: '4px 8px',
                                  borderRadius: 4,
                                  border: 'none',
                                  fontSize: 12,
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  backgroundColor: isAbsent ? '#ef4444' : '#1e293b',
                                  color: isAbsent ? '#fff' : '#94a3b8'
                                }}
                              >
                                A
                              </button>
                              <button
                                onClick={() => handleManualStatusChange(row.attendance?.id, 'REVIEW')}
                                style={{
                                  padding: '4px 8px',
                                  borderRadius: 4,
                                  border: 'none',
                                  fontSize: 12,
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  backgroundColor: isReview ? '#f59e0b' : '#1e293b',
                                  color: isReview ? '#fff' : '#94a3b8'
                                }}
                              >
                                ?
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                </div>
              </div>

              {/* Behavior Graph Card */}
              <div style={styles.chartCard}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                  <h3 style={{ fontSize: 16, fontWeight: 600 }}>Suivi du comportement en direct</h3>
                  <span style={{ fontSize: 12, color: behaviorActive ? '#10b981' : '#94a3b8' }}>
                    {behaviorActive ? '● En cours (YOLOv8)' : 'Désactivé'}
                  </span>
                </div>

                {behaviorHistory.length === 0 ? (
                  <div style={{ height: 180, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b', fontSize: 13, textAlign: 'center', padding: '0 20px', borderBottom: '1px solid #334155' }}>
                    {behaviorActive ? '⏳ Analyse en cours... En attente des premières captures de la caméra' : 'Le suivi est actuellement désactivé. Activez le bouton ci-dessus pour lancer l’analyse vidéo en direct.'}
                  </div>
                ) : (
                  <div style={{ height: 180, display: 'flex', alignItems: 'flex-end', gap: 6, padding: '10px 0', borderBottom: '1px solid #334155' }}>
                    {behaviorHistory.map((val, idx) => (
                      <div key={idx} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end' }}>
                        <div
                          title={`${val}% attentifs`}
                          style={{
                            width: '100%',
                            height: `${Math.max(val, 4)}%`,
                            backgroundColor: val > 75 ? '#10b981' : val > 50 ? '#f59e0b' : '#ef4444',
                            borderRadius: '4px 4px 0 0',
                            transition: 'height 0.3s ease'
                          }}
                        />
                        <span style={{ fontSize: 9, color: '#64748b', marginTop: 4 }}>{val}%</span>
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#64748b', marginTop: 8 }}>
                  <span>Début séance</span>
                  <span>En direct</span>
                </div>

                <div style={{ marginTop: 24, fontSize: 12, color: '#94a3b8', lineHeight: 1.6 }}>
                  💡 <b>Protection de la vie privée :</b> Les images sont analysées dans la mémoire vive puis immédiatement effacées. Seul le pourcentage global de la classe est conservé.
                </div>
              </div>
            </div>
          </>
        ) : (
          /* Students Management Tab */
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
              <div>
                <h1 style={{ fontSize: 24, fontWeight: 700, marginBottom: 4 }}>Gestion des Étudiants 👥</h1>
                <p style={{ color: '#94a3b8', fontSize: 14 }}>
                  Inscrire des étudiants et enregistrer leurs photos pour la reconnaissance faciale (ArcFace / InsightFace)
                </p>
              </div>
              <button
                onClick={() => setShowAddModal(true)}
                style={{
                  backgroundColor: '#0284c7',
                  color: '#ffffff',
                  border: 'none',
                  padding: '12px 20px',
                  borderRadius: 8,
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8
                }}
              >
                + Ajouter un nouvel étudiant
              </button>
            </div>

            {/* Students List Table */}
            <div style={styles.tableCard}>
              <div style={{ padding: '16px 20px', borderBottom: '1px solid #334155', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 style={{ fontSize: 16, fontWeight: 600 }}>Étudiants du groupe ({studentsList.length})</h3>
                <button
                  onClick={loadStudents}
                  style={{ background: 'transparent', border: '1px solid #334155', color: '#94a3b8', padding: '6px 12px', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}
                >
                  🔄 Actualiser
                </button>
              </div>

              <table style={styles.table}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid #334155', color: '#94a3b8', fontSize: 13 }}>
                    <th style={{ padding: '12px 20px' }}>Étudiant</th>
                    <th style={{ padding: '12px' }}>Matricule</th>
                    <th style={{ padding: '12px' }}>Groupe</th>
                    <th style={{ padding: '12px' }}>Statut Enrôlement AI</th>
                    <th style={{ padding: '12px 20px', textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {studentsList.map((st) => (
                    <tr key={st.id} style={{ borderBottom: '1px solid #1e293b' }}>
                      <td style={{ padding: '14px 20px', display: 'flex', alignItems: 'center', gap: 12 }}>
                        <div style={{
                          width: 38,
                          height: 38,
                          borderRadius: '50%',
                          backgroundColor: '#1e293b',
                          border: '2px solid #38bdf8',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: 700,
                          color: '#38bdf8'
                        }}>
                          {st.name.charAt(0)}
                        </div>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 15 }}>{st.name}</div>
                          <div style={{ fontSize: 12, color: '#64748b' }}>ID #{st.id}</div>
                        </div>
                      </td>
                      <td style={{ padding: '14px 12px', color: '#cbd5e1', fontSize: 13, fontFamily: 'monospace' }}>
                        {st.matricule}
                      </td>
                      <td style={{ padding: '14px 12px' }}>
                        <span style={{ backgroundColor: '#1e293b', padding: '4px 10px', borderRadius: 6, fontSize: 12, color: '#38bdf8', border: '1px solid #334155' }}>
                          {st.group?.name || 'GL5-G2'}
                        </span>
                      </td>
                      <td style={{ padding: '14px 12px' }}>
                        {st.enrolled ? (
                          <span style={{ ...styles.badge, backgroundColor: '#064e3b', color: '#34d399', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            ✓ Enrôlé ({st.faces || 1} photo)
                          </span>
                        ) : (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span style={{ ...styles.badge, backgroundColor: '#78350f', color: '#fbbf24' }}>
                              Non enrôlé
                            </span>
                            <label style={{ fontSize: 12, color: '#38bdf8', cursor: 'pointer', textDecoration: 'underline' }}>
                              Ajouter photo
                              <input
                                type="file"
                                accept="image/jpeg,image/png"
                                style={{ display: 'none' }}
                                onChange={(e) => handleUploadFace(st.id, e.target.files[0])}
                              />
                            </label>
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '14px 20px', textAlign: 'right' }}>
                        <button
                          onClick={() => handleDeleteStudent(st.id)}
                          style={{
                            backgroundColor: 'transparent',
                            border: '1px solid #7f1d1d',
                            color: '#f87171',
                            padding: '6px 12px',
                            borderRadius: 6,
                            cursor: 'pointer',
                            fontSize: 12
                          }}
                        >
                          Supprimer
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Modal: Ajouter un étudiant */}
            {showAddModal && (
              <div style={{
                position: 'fixed',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                backgroundColor: 'rgba(0,0,0,0.75)',
                backdropFilter: 'blur(4px)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 1000,
                padding: 20
              }}>
                <div style={{
                  backgroundColor: '#1e293b',
                  border: '1px solid #334155',
                  borderRadius: 14,
                  width: '100%',
                  maxWidth: 480,
                  padding: 24,
                  boxShadow: '0 20px 40px rgba(0,0,0,0.6)'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
                    <h2 style={{ fontSize: 18, fontWeight: 700, color: '#f8fafc' }}>
                      🎓 Ajouter un nouvel étudiant
                    </h2>
                    <button
                      onClick={() => setShowAddModal(false)}
                      style={{ background: 'transparent', border: 'none', color: '#94a3b8', fontSize: 20, cursor: 'pointer' }}
                    >
                      ✕
                    </button>
                  </div>

                  {addError && <div style={styles.errorBox}>{addError}</div>}

                  <form onSubmit={handleAddStudent} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    <div>
                      <label style={styles.label}>Nom et Prénom (الاسم الكامل) *</label>
                      <input
                        type="text"
                        placeholder="Ex: Mohamed Cherif"
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        style={styles.input}
                        required
                      />
                    </div>

                    <div>
                      <label style={styles.label}>Numéro de Matricule (رقم القيد) *</label>
                      <input
                        type="text"
                        placeholder="Ex: 202231045009"
                        value={newMatricule}
                        onChange={(e) => setNewMatricule(e.target.value)}
                        style={styles.input}
                        required
                      />
                    </div>

                    <div>
                      <label style={styles.label}>Photo d'enrôlement (صورة واضحة للوجه)</label>
                      <input
                        type="file"
                        accept="image/jpeg,image/png"
                        onChange={(e) => setSelectedPhoto(e.target.files[0])}
                        style={{ ...styles.input, padding: '8px' }}
                      />
                      <small style={{ color: '#94a3b8', fontSize: 11, display: 'block', marginTop: 4 }}>
                        📸 سيقوم الذكاء الاصطناعي (InsightFace) تلقائياً باستخراج متجهة البصمة (512-d ArcFace) للتعرف عليه في القاعة.
                      </small>
                    </div>

                    <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
                      <button
                        type="button"
                        onClick={() => setShowAddModal(false)}
                        style={{
                          flex: 1,
                          backgroundColor: 'transparent',
                          border: '1px solid #475569',
                          color: '#cbd5e1',
                          padding: '12px',
                          borderRadius: 8,
                          cursor: 'pointer',
                          fontWeight: 600
                        }}
                      >
                        Annuler (إلغاء)
                      </button>
                      <button
                        type="submit"
                        disabled={savingStudent}
                        style={{
                          flex: 1.5,
                          backgroundColor: '#0284c7',
                          color: '#fff',
                          border: 'none',
                          padding: '12px',
                          borderRadius: 8,
                          cursor: 'pointer',
                          fontWeight: 600
                        }}
                      >
                        {savingStudent ? '⏳ Enregistrement...' : 'Enregistrer et Enrôler'}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Modal: Nouvelle séance (حصة جديدة) */}
        {showSessionModal && (
          <div style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.85)',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            zIndex: 100
          }}>
            <div style={{
              backgroundColor: '#1e293b',
              border: '1px solid #334155',
              borderRadius: 12,
              padding: 32,
              width: '100%',
              maxWidth: 440,
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5)'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
                <h2 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>حصة جديدة · Nouvelle séance</h2>
                <button
                  onClick={() => setShowSessionModal(false)}
                  style={{ background: 'transparent', border: 'none', color: '#94a3b8', fontSize: 20, cursor: 'pointer' }}
                >
                  ✕
                </button>
              </div>

              {sessionError && <div style={styles.errorBox}>{sessionError}</div>}

              <form onSubmit={handleCreateSession} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div>
                  <label style={styles.label}>Matière / عنوان الحصة *</label>
                  <input
                    type="text"
                    placeholder="Ex: Cours d'Ingénierie Logicielle"
                    value={newSubject}
                    onChange={(e) => setNewSubject(e.target.value)}
                    style={styles.input}
                    required
                  />
                </div>

                <div style={{ display: 'flex', gap: 12 }}>
                  <div style={{ flex: 1 }}>
                    <label style={styles.label}>Heure début (البداية)</label>
                    <input
                      type="time"
                      value={newStartTime}
                      onChange={(e) => setNewStartTime(e.target.value)}
                      style={styles.input}
                      required
                    />
                  </div>
                  <div style={{ flex: 1 }}>
                    <label style={styles.label}>Heure fin (النهاية)</label>
                    <input
                      type="time"
                      value={newEndTime}
                      onChange={(e) => setNewEndTime(e.target.value)}
                      style={styles.input}
                      required
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
                  <button
                    type="button"
                    onClick={() => setShowSessionModal(false)}
                    style={{
                      flex: 1,
                      backgroundColor: 'transparent',
                      border: '1px solid #475569',
                      color: '#cbd5e1',
                      padding: '12px',
                      borderRadius: 8,
                      cursor: 'pointer',
                      fontWeight: 600
                    }}
                  >
                    Annuler (إلغاء)
                  </button>
                  <button
                    type="submit"
                    disabled={savingSession}
                    style={{
                      flex: 1.5,
                      backgroundColor: '#7c3aed',
                      color: '#fff',
                      border: 'none',
                      padding: '12px',
                      borderRadius: 8,
                      cursor: 'pointer',
                      fontWeight: 600
                    }}
                  >
                    {savingSession ? '⏳ Création...' : 'Créer la séance (إنشاء الحصة)'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
      <AssistantPanel />
    </div>
  );
}

const styles = {
  appContainer: { minHeight: '100vh', backgroundColor: '#0f172a', color: '#f8fafc' },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 32px', backgroundColor: '#1e293b', borderBottom: '1px solid #334155' },
  logo: { fontSize: 20, fontWeight: 700, color: '#38bdf8', letterSpacing: '0.5px' },
  logoutBtn: { backgroundColor: 'transparent', border: '1px solid #475569', color: '#94a3b8', padding: '6px 14px', borderRadius: 6, cursor: 'pointer' },
  main: { maxWidth: 1200, margin: '0 auto', padding: '32px 20px' },
  banner: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 },
  devicePill: { display: 'flex', alignItems: 'center', gap: 8, backgroundColor: '#1e293b', border: '1px solid #334155', padding: '8px 16px', borderRadius: 20, fontSize: 13, color: '#cbd5e1' },
  statusDot: { width: 8, height: 8, borderRadius: '50%' },
  actionsBar: { display: 'flex', alignItems: 'center', gap: 16, marginBottom: 24 },
  callBtn: { backgroundColor: '#10b981', color: '#ffffff', border: 'none', padding: '12px 24px', borderRadius: 8, fontSize: 15, fontWeight: 600, cursor: 'pointer', transition: 'all 0.2s' },
  toggleGroup: { display: 'flex', alignItems: 'center', gap: 12, backgroundColor: '#1e293b', padding: '8px 16px', borderRadius: 8, border: '1px solid #334155' },
  switch: { width: 44, height: 24, borderRadius: 12, border: 'none', padding: 2, cursor: 'pointer', display: 'flex', alignItems: 'center', transition: 'background-color 0.2s' },
  switchKnob: { width: 20, height: 20, borderRadius: '50%', backgroundColor: '#ffffff', transition: 'transform 0.2s' },
  exportBtn: { marginLeft: 'auto', backgroundColor: '#1e293b', border: '1px solid #334155', color: '#cbd5e1', padding: '10px 18px', borderRadius: 8, cursor: 'pointer', fontSize: 14 },
  countersGrid: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16, marginBottom: 24 },
  counterCard: { backgroundColor: '#1e293b', borderLeft: '4px solid', padding: '16px 20px', borderRadius: 8 },
  splitGrid: { display: 'grid', gridTemplateColumns: 'minmax(0, 1.7fr) minmax(0, 1fr)', gap: 24, alignItems: 'start' },
  tableCard: { backgroundColor: '#1e293b', borderRadius: 10, border: '1px solid #334155', overflow: 'hidden', minWidth: 0 },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 14 },
  badge: { padding: '4px 10px', borderRadius: 12, fontSize: 12, fontWeight: 600, textTransform: 'capitalize' },
  chartCard: { backgroundColor: '#1e293b', borderRadius: 10, border: '1px solid #334155', padding: 20, minWidth: 0, overflow: 'hidden' },
  loginContainer: { minHeight: '100vh', display: 'flex', justifyContent: 'center', alignItems: 'center', backgroundColor: '#0f172a' },
  loginCard: { backgroundColor: '#1e293b', border: '1px solid #334155', borderRadius: 12, padding: 36, width: '100%', maxWidth: 400 },
  logoBadge: { display: 'inline-block', backgroundColor: '#0369a1', color: '#e0f2fe', padding: '4px 8px', borderRadius: 4, fontSize: 11, fontWeight: 700, marginBottom: 12 },
  label: { display: 'block', fontSize: 13, color: '#cbd5e1', marginBottom: 6 },
  input: { width: '100%', padding: '10px 12px', backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: 6, color: '#ffffff', fontSize: 14, boxSizing: 'border-box' },
  primaryButton: { backgroundColor: '#0284c7', color: '#ffffff', border: 'none', padding: '12px', borderRadius: 6, fontSize: 15, fontWeight: 600, cursor: 'pointer', marginTop: 8 },
  errorBox: { backgroundColor: '#7f1d1d', color: '#fecaca', padding: '8px 12px', borderRadius: 6, fontSize: 13, marginBottom: 16 }
};
