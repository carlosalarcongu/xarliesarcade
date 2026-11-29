(() => {
  const socket = io();
  const $ = (id) => document.getElementById(id);
  const sessionKey = 'isoItilChallengeSession';
  let session = null;
  let activeQuestion = null;
  let answered = false;
  let timerInterval = null;
  let toastTimeout = null;
  let latestPlayers = [];
  const answerColors = ['#ef536d', '#3977e4', '#18ad91', '#e88d32'];

  function showToast(message) {
    const toast = $('toast');
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => toast.classList.remove('show'), 2800);
  }

  function showScreen(id) {
    document.querySelectorAll('.screen').forEach((screen) => screen.classList.toggle('active', screen.id === id));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function saveSession() {
    if (session) localStorage.setItem(sessionKey, JSON.stringify(session));
  }

  function clearSession() {
    session = null;
    localStorage.removeItem(sessionKey);
  }

  function renderPlayers(players) {
    latestPlayers = players || [];
    $('playerCount').textContent = String(latestPlayers.length);
    $('players').innerHTML = latestPlayers.map((player) => `<span class="player-chip ${player.online ? '' : 'offline'}"><i class="player-dot"></i>${escapeHtml(player.name)}</span>`).join('') || '<span class="fineprint">Todavía no hay participantes. ¡Invita al grupo!</span>';
    if (session?.role === 'host') $('startGame').disabled = latestPlayers.length === 0;
  }

  function renderLeaderboard(players, target = 'leaderboard') {
    const board = $(target);
    const list = players || [];
    board.innerHTML = list.map((player, index) => `<div class="leader-row"><span class="leader-rank">${index === 0 ? '👑' : index + 1}</span><span class="leader-name">${escapeHtml(player.name)}</span><span class="leader-score">${Number(player.score) || 0} pts</span></div>`).join('') || '<p class="fineprint">Aún no hay puntuaciones.</p>';
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
  }

  function openLobby(state) {
    $('roomCode').textContent = state.code;
    $('hostTools').classList.toggle('hidden', session?.role !== 'host');
    $('playerWaiting').classList.toggle('hidden', session?.role !== 'player');
    showScreen('lobby');
    if (state.players) renderPlayers(state.players);
  }

  function renderQuestion(data) {
    activeQuestion = data;
    answered = Boolean(data.answered);
    $('questionCategory').textContent = data.category;
    $('questionCounter').textContent = `${data.number} / ${data.total}`;
    $('difficulty').textContent = data.difficulty.toLocaleUpperCase('es');
    $('questionText').textContent = data.question;
    $('answerGrid').innerHTML = data.answers.map((answer, index) => `<button class="answer" data-answer="${index}" ${session?.role === 'host' || answered ? 'disabled' : ''}><span class="answer-letter">${String.fromCharCode(65 + index)}</span><span>${escapeHtml(answer)}</span></button>`).join('');
    $('answerGrid').querySelectorAll('.answer').forEach((button) => button.addEventListener('click', () => submitAnswer(Number(button.dataset.answer), button)));
    $('answerFeedback').textContent = session?.role === 'host' ? 'Vista del anfitrión: las respuestas aún están ocultas.' : answered ? '✅ Tu respuesta está registrada. ¡A esperar!' : 'Toca una respuesta para bloquear tu elección.';
    $('hostNextQuestion').classList.toggle('hidden', session?.role !== 'host');
    showScreen('question');
    startClock(data.deadlineAt);
  }

  function startClock(deadlineAt) {
    clearInterval(timerInterval);
    const update = () => {
      const remaining = Math.max(0, deadlineAt - Date.now());
      const seconds = Math.ceil(remaining / 1000);
      $('timerLabel').textContent = String(seconds);
      $('timerBar').style.width = `${Math.max(0, Math.min(100, remaining / (activeQuestion.seconds * 1000) * 100))}%`;
      if (seconds <= 5) $('timerLabel').style.color = '#ff7189';
      else $('timerLabel').style.color = '#fff';
      if (remaining <= 0) clearInterval(timerInterval);
    };
    update();
    timerInterval = setInterval(update, 100);
  }

  function submitAnswer(index, button) {
    if (!session || session.role !== 'player' || answered) return;
    answered = true;
    document.querySelectorAll('.answer').forEach((answer) => { answer.disabled = true; });
    button.classList.add('selected');
    $('answerFeedback').textContent = 'Enviando respuesta…';
    socket.emit('iso:player:answer', { answerIndex: index }, (result) => {
      if (!result?.ok) {
        answered = false;
        $('answerFeedback').textContent = result?.error || 'No se pudo registrar la respuesta.';
        return;
      }
      $('answerFeedback').textContent = '✅ ¡Respuesta bloqueada! A esperar el resultado…';
    });
  }

  function renderResult(data) {
    clearInterval(timerInterval);
    activeQuestion = null;
    $('resultTitle').textContent = data.correctCount === undefined ? 'Respuesta revelada' : `${data.correctCount} de ${data.answersCount} acertaron`;
    $('resultIcon').textContent = data.correctCount === undefined ? '💡' : data.correctCount ? '🎯' : '🧠';
    $('correctAnswer').textContent = `✅ ${data.answers[data.correctIndex]}`;
    $('resultExplanation').textContent = data.explanation;
    $('sourceInfo').innerHTML = `Referencia: ${escapeHtml(data.edition)} · <a href="${escapeHtml(data.source)}" target="_blank" rel="noopener">Consultar fuente oficial ↗</a>`;
    $('roundLabel').textContent = `Pregunta ${data.number} / ${data.total}`;
    renderLeaderboard(data.leaderboard);
    $('hostNextRound').classList.toggle('hidden', session?.role !== 'host');
    $('autoNext').classList.toggle('hidden', session?.role === 'host');
    showScreen('result');
  }

  function renderFinal(data) {
    clearInterval(timerInterval);
    clearSession();
    const podium = data.podium || [];
    const order = podium.length > 1 ? [podium[1], podium[0], podium[2]].filter(Boolean) : podium;
    const positions = podium.length > 1 ? ['second', 'first', 'third'] : ['first', 'second', 'third'];
    const medals = { first: '🥇', second: '🥈', third: '🥉' };
    $('podium').innerHTML = order.map((player, index) => `<div class="podium-place ${positions[index]}"><span class="medal">${medals[positions[index]]}</span><span class="podium-name">${escapeHtml(player.name)}</span><span class="podium-score">${Number(player.score) || 0} puntos</span><b>${index === 0 && podium.length === 1 ? '1.º' : positions[index] === 'first' ? '1.º' : positions[index] === 'second' ? '2.º' : '3.º'}</b></div>`).join('') || '<p class="fineprint">La partida terminó sin participantes.</p>';
    renderLeaderboard(data.leaderboard, 'finalLeaderboard');
    $('finalCode').textContent = data.code || '';
    showScreen('final');
  }

  function requestResume() {
    if (!session) return;
    socket.emit('iso:resume', session, (result) => {
      if (!result?.ok) {
        clearSession();
        return;
      }
      if (result.role === 'host') openLobby(result.state);
      else openLobby({ code: result.state.code, players: result.state.players });
    });
  }

  $('createGame').addEventListener('click', () => {
    socket.emit('iso:host:create', { seconds: Number($('timerSeconds').value), questionCount: Number($('questionCount').value) }, (result) => {
      if (!result?.ok) return showToast(result?.error || 'No se pudo crear la sala.');
      session = { role: 'host', code: result.code, token: result.hostToken };
      saveSession();
      openLobby({ code: result.code, players: [] });
      showToast('Sala creada. Comparte el código para invitar.');
    });
  });

  $('joinCode').addEventListener('input', (event) => { event.target.value = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); });
  $('joinGame').addEventListener('click', () => {
    const code = $('joinCode').value.trim().toUpperCase();
    const name = $('playerName').value.trim();
    socket.emit('iso:player:join', { code, name }, (result) => {
      if (!result?.ok) return showToast(result?.error || 'No se pudo entrar a la sala.');
      session = { role: 'player', code: result.code, token: result.playerToken };
      saveSession();
      openLobby({ code: result.code, players: latestPlayers });
    });
  });

  $('startGame').addEventListener('click', () => socket.emit('iso:host:start', session, (result) => { if (!result?.ok) showToast(result?.error || 'No se pudo iniciar.'); }));
  $('hostNextQuestion').addEventListener('click', () => socket.emit('iso:host:next', session, (result) => { if (!result?.ok) showToast(result?.error || 'No se pudo avanzar.'); }));
  $('hostNextRound').addEventListener('click', () => socket.emit('iso:host:next', session, (result) => { if (!result?.ok) showToast(result?.error || 'No se pudo avanzar.'); }));
  $('endLobby').addEventListener('click', () => socket.emit('iso:host:end', session, () => {}));
  $('copyCode').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('roomCode').textContent); showToast('Código copiado.'); }
    catch { showToast(`Código: ${$('roomCode').textContent}`); }
  });

  socket.on('connect', requestResume);
  socket.on('iso:error', (message) => { if (message?.error) showToast(message.error); });
  socket.on('iso:host:created', (data) => { if (!session) return; $('roomCode').textContent = data.code; });
  socket.on('iso:player:joined', (data) => { if (session?.code === data.code) { saveSession(); openLobby({ code: data.code, players: latestPlayers }); } });
  socket.on('iso:resumed', (data) => {
    if (!data?.ok) return;
    session = { ...session, role: data.role, code: data.state.code };
    saveSession();
    if (data.state.phase === 'lobby') openLobby(data.state);
    else if (data.state.phase === 'final') showScreen('final');
  });
  socket.on('iso:players', renderPlayers);
  socket.on('iso:started', () => showScreen('question'));
  socket.on('iso:question', renderQuestion);
  socket.on('iso:answer:received', (data) => { if (data?.ok) $('answerFeedback').textContent = '✅ ¡Respuesta bloqueada! A esperar el resultado…'; });
  socket.on('iso:leaderboard', (players) => {
    latestPlayers = players;
    if ($('question').classList.contains('active')) {
      const answeredCount = players.filter((player) => player.answered).length;
      if (session?.role === 'host') $('answerFeedback').textContent = `${answeredCount} participante${answeredCount === 1 ? '' : 's'} ya respondió.`;
    }
  });
  socket.on('iso:result', renderResult);
  socket.on('iso:final', renderFinal);
  socket.on('iso:host:status', (data) => { if (!data.online && session?.role === 'player') showToast('El anfitrión se ha desconectado. La partida sigue activa.'); });

  try {
    const stored = localStorage.getItem(sessionKey);
    if (stored) session = JSON.parse(stored);
  } catch { clearSession(); }
  if (session) $('joinCode').value = session.code || '';
})();
