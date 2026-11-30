(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var apiUrl = null;
  var pdfText = '';
  // The resume text behind the review on screen. Needed for apply-and-re-score.
  var state = { id: null, resume: '', role: '', jd: '' };

  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  }

  // Per-tab memory of resume text so a refresh does not lose the fix loop.
  function remember(id, s) {
    try { sessionStorage.setItem('rl:' + id, JSON.stringify({ resume: s.resume, role: s.role, jd: s.jd })); } catch (e) { /* storage unavailable */ }
  }
  function recall(id) {
    try { return JSON.parse(sessionStorage.getItem('rl:' + id) || 'null'); } catch (e) { return null; }
  }

  function loadConfig() {
    if (apiUrl) return Promise.resolve(apiUrl);
    return fetch('config.json', { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('config'); return r.json(); })
      .then(function (c) { apiUrl = String(c.apiUrl).replace(/\/$/, ''); return apiUrl; });
  }

  function showError(id, msg) {
    var e = $(id);
    e.textContent = msg || '';
    e.hidden = !msg;
  }

  function setLoading(btn, on, label) {
    btn.disabled = on;
    btn.classList.toggle('loading', on);
    if (label) btn.querySelector('.btn-label').textContent = label;
  }

  // ---------- PDF parsing (client side) ----------
  function extractPdfText(file) {
    if (!window.pdfjsLib) return Promise.reject(new Error('PDF reader failed to load. Paste the text instead.'));
    return file.arrayBuffer()
      .then(function (buf) { return window.pdfjsLib.getDocument({ data: buf }).promise; })
      .then(function (pdf) {
        var pages = [];
        for (var i = 1; i <= Math.min(pdf.numPages, 5); i++) {
          pages.push(pdf.getPage(i).then(function (p) { return p.getTextContent(); })
            .then(function (tc) {
              var out = '', lastY = null;
              tc.items.forEach(function (it) {
                var y = it.transform ? it.transform[5] : null;
                if (lastY !== null && y !== null && Math.abs(y - lastY) > 2) out += '\n';
                out += it.str + (it.hasEOL ? '\n' : ' ');
                lastY = y;
              });
              return out;
            }));
        }
        return Promise.all(pages);
      })
      .then(function (pages) { return pages.join('\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim(); });
  }

  function handleFile(file) {
    showError('error', '');
    if (!file) return;
    if (file.type !== 'application/pdf') { showError('error', 'Please choose a PDF file.'); return; }
    if (file.size > 5 * 1024 * 1024) { showError('error', 'That PDF is over 5 MB. Try exporting a smaller one.'); return; }
    $('drop-title').textContent = 'Reading ' + file.name + '...';
    extractPdfText(file).then(function (text) {
      if (text.length < 200) throw new Error('Could not read much text from that PDF (is it a scanned image?). Paste the text instead.');
      pdfText = text;
      $('drop').classList.add('ready');
      $('drop-title').textContent = file.name;
      $('drop-sub').textContent = text.length.toLocaleString() + ' characters extracted. Click to replace.';
    }).catch(function (e) {
      pdfText = '';
      $('drop').classList.remove('ready');
      $('drop-title').textContent = 'Drop your resume PDF here';
      showError('error', e.message || 'Could not read that PDF.');
    });
  }

  var drop = $('drop');
  drop.addEventListener('click', function () { $('file').click(); });
  drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('file').click(); } });
  $('file').addEventListener('change', function (e) { handleFile(e.target.files[0]); });
  ['dragenter', 'dragover'].forEach(function (t) {
    drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('over'); });
  });
  ['dragleave', 'drop'].forEach(function (t) {
    drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove('over'); });
  });
  drop.addEventListener('drop', function (e) { handleFile(e.dataTransfer.files[0]); });

  // ---------- API ----------
  function api(path, opts) {
    return loadConfig().then(function (base) { return fetch(base + path, opts); })
      .then(function (r) {
        return r.text().then(function (t) {
          var data = null;
          try { data = JSON.parse(t); } catch (e) { /* non-JSON error page */ }
          if (r.status === 429) throw new Error('The panel is busy right now. Please wait a few seconds and try again.');
          if (!r.ok) throw new Error((data && data.error) || ('Something went wrong (HTTP ' + r.status + '). Please try again.'));
          return data;
        });
      });
  }

  function submitReview(resume, role, jd, parentId) {
    var body = { resumeText: resume, targetRole: role };
    if (jd) body.jobDescription = jd;
    if (parentId) body.parentId = parentId;
    return api('/reviews', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (data) {
      state = { id: data.id, resume: resume, role: role, jd: jd };
      remember(data.id, state);
      history.pushState(null, '', '?id=' + encodeURIComponent(data.id));
      render(data);
    });
  }

  $('review-form').addEventListener('submit', function (e) {
    e.preventDefault();
    showError('error', '');
    var role = $('role').value.trim();
    var text = pdfText || $('text').value.trim();
    var jd = $('jd').value.trim();
    if (!role) { showError('error', 'Tell the panel the role you are targeting.'); $('role').focus(); return; }
    if (text.length < 200) { showError('error', 'Upload a PDF or paste at least a few lines of your resume.'); return; }

    var btn = $('submit');
    setLoading(btn, true, 'The panel is reading...');
    submitReview(text, role, jd, null)
      .catch(function (err) { showError('error', err.message); })
      .then(function () { setLoading(btn, false, 'Convene the panel'); });
  });

  // ---------- Fix loop: swap rewrites into the resume ----------
  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  // PDF extraction mangles whitespace, so match the "before" text word by word.
  function locate(resume, before) {
    var words = before.trim().split(/\s+/).filter(Boolean);
    if (!words.length) return null;
    var re = new RegExp(words.map(escapeRe).join('\\s+'), 'i');
    return re.exec(resume);
  }

  function selectedRewrites() {
    return Array.prototype.slice.call(document.querySelectorAll('#bullets input:checked'))
      .map(function (cb) { return cb._rewrite; });
  }

  function updateApplyButton() {
    var n = selectedRewrites().length;
    var btn = $('apply');
    btn.disabled = n === 0;
    btn.querySelector('.btn-label').textContent = 'Apply ' + n + ' and re-score';
  }

  $('apply').addEventListener('click', function () {
    showError('loop-error', '');
    var picks = selectedRewrites();
    var resume = state.resume;
    picks.forEach(function (b) {
      var m = locate(resume, b.before);
      if (m) resume = resume.slice(0, m.index) + b.after + resume.slice(m.index + m[0].length);
    });
    var btn = $('apply');
    setLoading(btn, true, 'Re-scoring...');
    submitReview(resume, state.role, state.jd, state.id)
      .catch(function (err) { showError('loop-error', err.message); })
      .then(function () { setLoading(btn, false); updateApplyButton(); });
  });

  // ---------- Rendering (textContent only, never innerHTML with model output) ----------
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function fill(id, nodes, empty) {
    var root = $(id);
    root.replaceChildren.apply(root, nodes.length ? nodes : [el('p', 'muted', empty || 'Nothing here.')]);
  }

  function colorFor(score) {
    return score >= 75 ? 'var(--good)' : score >= 50 ? 'var(--medium)' : 'var(--high)';
  }

  function animateScore(score) {
    var ring = $('score-ring');
    ring.style.setProperty('--c', colorFor(score));
    var n = 0;
    var tick = setInterval(function () {
      n = Math.min(score, n + 2);
      $('score').textContent = n;
      ring.style.setProperty('--p', n);
      if (n >= score) clearInterval(tick);
    }, 12);
  }

  function renderJourney(data, score) {
    var hist = data.history || [];
    if (!hist.length) { $('journey').hidden = true; return; }
    var nodes = [];
    hist.forEach(function (h) {
      var a = el('a', null, String(h.score));
      a.href = '?id=' + encodeURIComponent(h.id);
      nodes.push(a, el('span', 'arrow', '>'));
    });
    nodes.push(el('span', 'now', String(score)));
    $('journey-steps').replaceChildren.apply($('journey-steps'), nodes);
    var delta = score - hist[0].score;
    var d = $('journey-delta');
    d.textContent = (delta > 0 ? '+' : '') + delta;
    d.className = 'delta ' + (delta > 0 ? 'up' : delta < 0 ? 'down' : '');
    $('journey').hidden = false;
  }

  function renderPanel(panel) {
    fill('panel', (panel || []).map(function (p) {
      var card = el('div', 'card persona');
      var top = el('div', 'persona-top');
      var name = el('div');
      name.append(el('strong', null, p.name));
      top.append(el('span', 'who ' + p.key, p.key.toUpperCase()), name, el('span', 'persona-score', String(p.score)));
      var bar = el('div', 'bar');
      var fillBar = el('i');
      fillBar.style.background = colorFor(p.score);
      bar.append(fillBar);
      requestAnimationFrame(function () { fillBar.style.width = p.score + '%'; });
      card.append(top, bar, el('p', null, p.headline));
      return card;
    }));
  }

  function renderBullets(bullets) {
    var canApply = !!state.resume;
    var root = $('bullets');
    var rows = (bullets || []).map(function (b) {
      var found = canApply && !!locate(state.resume, b.before);
      var row = el('label', 'bullet' + (canApply && !found ? ' nomatch' : ''));
      var before = el('p', 'before'); before.append(el('b', null, 'Before'), el('s', null, b.before));
      var after = el('p', 'after'); after.append(el('b', null, 'After'), document.createTextNode(b.after));
      if (found) {
        var cb = el('input');
        cb.type = 'checkbox';
        cb._rewrite = b;
        cb.addEventListener('change', updateApplyButton);
        row.append(cb);
      }
      row.append(before, after);
      return row;
    });
    root.replaceChildren.apply(root, rows.length ? rows : [el('p', 'muted', 'No rewrites suggested this round.')]);

    var note = $('loop-note');
    if (!canApply) {
      note.textContent = 'Open this review in the browser that created it to apply fixes. Share links are read-only.';
      note.hidden = false;
    } else if (rows.length && !root.querySelector('input')) {
      note.textContent = 'The panel quoted lines that do not appear word for word in your resume, so they cannot be swapped automatically. Copy the rewrites by hand.';
      note.hidden = false;
    } else {
      note.hidden = true;
    }
    updateApplyButton();
  }

  function render(data) {
    var r = data.review || {};
    var score = Math.max(0, Math.min(100, Number(r.score) || 0));
    animateScore(score);
    renderJourney(data, score);

    $('result-role').textContent = 'Reviewed for: ' + (data.targetRole || 'your target role') + (data.usedJobDescription ? ' (with job description)' : '');
    $('verdict').textContent = r.verdict || '';

    renderPanel(r.panel);
    renderBullets(r.rewrittenBullets);

    fill('improvements', (r.improvements || []).map(function (i) {
      var li = el('li');
      var tag = el('div');
      tag.append(el('span', 'sev ' + i.severity, i.severity));
      if (i.by) tag.append(el('span', 'by', i.by));
      li.append(tag, el('p', 'issue', i.issue), el('p', 'fix', i.fix));
      return li;
    }));
    fill('strengths', (r.strengths || []).map(function (s) { return el('li', null, s); }));
    fill('keywords', (r.missingKeywords || []).map(function (k) { return el('span', null, k); }), 'No major keyword gaps.');
    fill('questions', (r.interviewQuestions || []).map(function (q) { return el('li', null, q); }));

    $('input-view').hidden = true;
    $('result-view').hidden = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  $('copy-link').addEventListener('click', function () {
    var btn = this;
    navigator.clipboard.writeText(location.href).then(function () {
      btn.textContent = 'Link copied';
      setTimeout(function () { btn.textContent = 'Copy share link'; }, 1600);
    });
  });

  // ---------- Shared link / refresh / back button ----------
  function loadFromUrl() {
    var id = new URLSearchParams(location.search).get('id');
    if (!id) { $('result-view').hidden = true; $('input-view').hidden = false; return; }
    var saved = recall(id);
    state = saved ? { id: id, resume: saved.resume, role: saved.role, jd: saved.jd } : { id: id, resume: '', role: '', jd: '' };
    api('/reviews/' + encodeURIComponent(id))
      .then(render)
      .catch(function (err) { $('input-view').hidden = false; showError('error', err.message); });
  }
  window.addEventListener('popstate', loadFromUrl);
  loadFromUrl();
})();
