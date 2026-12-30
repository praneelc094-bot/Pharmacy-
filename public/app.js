{
  const $ = (s) => document.querySelector(s);
  const lines = $('#lines');
  const HI = {
    Copied: 'कॉपी हो गया', 'Press Ctrl+C': 'Ctrl+C दबाएँ', Close: 'बंद करें', Menu: 'मेनू', 'Schedule H1': 'शेड्यूल H1', 'Schedule X': 'शेड्यूल X',
    'This bill has a Schedule X medicine. Fill in all four fields.': 'इस बिल में शेड्यूल X की दवा है। चारों खाने भरें।',
    'This bill has a Schedule H1 medicine. Enter the patient’s name and the doctor’s name and address.': 'इस बिल में शेड्यूल H1 की दवा है। मरीज़ का नाम और डॉक्टर का नाम व पता लिखें।',
  };
  const t = (s) => document.documentElement.lang === 'hi' ? HI[s] ?? s : s;
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('print' in b.dataset) print();
    if (b.dataset.copy) {
      const i = document.getElementById(b.dataset.copy);
      i.select();
      try { await navigator.clipboard.writeText(i.value); b.textContent = t('Copied'); } catch { b.textContent = t('Press Ctrl+C'); }
    }
    if ('menu' in b.dataset) {
      const open = b.closest('.board').classList.toggle('open');
      b.setAttribute('aria-expanded', open);
      b.textContent = t(open ? 'Close' : 'Menu');
    }
    if ('add' in b.dataset) {
      const row = lines.lastElementChild.cloneNode(true), n = Date.now();
      row.querySelectorAll('input').forEach((i) => { i.value = ''; i.id = i.name + n; });
      lines.append(row);
      rx();
      row.querySelector('input').focus();
    }
    if ('remove' in b.dataset) {
      if (lines.children.length > 1) b.closest('.line').remove();
      else b.closest('.line').querySelectorAll('input').forEach((i) => { i.value = ''; });
      rx();
    }
  });
  // Mark H1 and X lines, and light up the patient fields as soon as one is on the bill.
  const sched = new Map([...document.querySelectorAll('#batches option')].map((o) => [o.value, o.dataset.s]));
  const hint = $('#rxhint')?.textContent;
  const rx = () => {
    const s = [...lines.querySelectorAll('.line')].map((row) => {
      const v = sched.get(row.querySelector('[name=item]').value), tag = row.querySelector('[data-tag]');
      tag.hidden = v !== 'H1' && v !== 'X';
      tag.textContent = tag.hidden ? '' : t(`Schedule ${v}`);
      tag.className = `tag rx${v === 'X' ? ' x' : ''}`;
      return v;
    });
    const h1 = s.includes('H1') || s.includes('X'), x = s.includes('X');
    for (const [id, on] of [['patient', h1], ['prescriber', h1], ['patient_address', x], ['prescription_no', x]]) $('#' + id).required = on;
    $('#rx').classList.toggle('on', h1);
    $('#rx').classList.toggle('all', x);
    $('#rxhint').textContent = x ? t('This bill has a Schedule X medicine. Fill in all four fields.') : h1 ? t('This bill has a Schedule H1 medicine. Enter the patient’s name and the doctor’s name and address.') : hint;
  };
  if (lines) { lines.addEventListener('input', rx); rx(); }

  // Tick each password rule as it is met. The site checks all of them again when the form is sent.
  if ($('#rules')) {
    const p = $('#password'), again = $('#again');
    const look = () => {
      const met = { long: [...p.value].length >= 10, mix: /\p{L}/u.test(p.value) && /\p{N}/u.test(p.value) };
      for (const k in met) $(`[data-rule=${k}]`).classList.toggle('met', met[k]);
      $('#differ').hidden = !again.value || p.value.startsWith(again.value) && document.activeElement === again || p.value === again.value;
    };
    for (const i of [p, again]) for (const e of ['input', 'blur']) i.addEventListener(e, look);
  }

  const box = $('#billbox');
  if (box) {
    const show = () => { const on = $('[name=mode]:checked').value === 'purchase'; box.hidden = !on; $('#supplier').required = $('#bill').required = on; };
    document.querySelectorAll('[name=mode]').forEach((r) => r.addEventListener('change', show)); show();
  }
  const med = $('#newmed');
  if (med) {
    const known = new Set([...document.querySelectorAll('#names option')].map((o) => o.value.toLowerCase()));
    const show = () => { const n = $('#name').value.trim().replace(/\s+/g, ' ').toLowerCase(), isNew = !!n && !known.has(n); med.hidden = !isNew; $('#schedule').required = isNew; };
    $('#name').addEventListener('input', show); show();
  }
}
