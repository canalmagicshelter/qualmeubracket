'use strict';

// Categorias das Game Changers no anúncio de 14/12/2026. Quem é Game Changer vem do Scryfall.
const CATEGORIES = {
  'Disrupção': ['Aura Shards', 'Braids, Cabal Minion', 'Cyclonic Rift', 'Drannith Magistrate', 'Farewell', 'Fierce Guardianship', 'Force of Will', 'Glacial Chasm', 'Grand Arbiter Augustin IV', 'Humility', 'Narset, Parter of Veils', 'Notion Thief', 'Opposition Agent', 'Orcish Bowmasters', "Teferi's Protection", 'Tergrid, God of Fright', 'The Tabernacle at Pendrell Vale'],
  'Tutor': ['Crop Rotation', 'Demonic Consultation', 'Demonic Tutor', 'Enlightened Tutor', 'Entomb', 'Gamble', 'Gifts Ungiven', 'Imperial Seal', 'Intuition', 'Mystical Tutor', 'Natural Order', 'Survival of the Fittest', 'Tainted Pact', 'Vampiric Tutor', 'Worldly Tutor'],
  'Vantagem de recursos': ["Bolas's Citadel", 'Field of the Dead', 'Griselbrand', "Jeska's Will", 'Mana Drain', 'Necropotence', 'Rhystic Study', 'Seedborn Muse', 'Smothering Tithe', 'Sylvan Primordial', 'The One Ring'],
  'Fast mana permanente': ['Ancient Tomb', 'Chrome Mox', "Gaea's Cradle", 'Gemstone Caverns', 'Grim Monolith', "Lion's Eye Diamond", 'Mana Vault', "Mishra's Workshop", 'Mox Amber', 'Mox Diamond', 'Mox Opal', "Serra's Sanctum"],
  'Peça de combo': ['Ad Nauseam', 'Displacer Kitten', "Thassa's Oracle", 'Underworld Breach'],
};

// Fora das listas oficiais, mas perto da definição de Mass Land Denial: só avisa, não muda o bracket.
const DEBATABLE = {
  'Vorinclex, Voice of Hunger': 'mantém virados os terrenos que os oponentes usarem para mana',
};

const NAMES = { 1: 'Exhibition', 2: 'Battlecruiser', 3: 'Clash', 4: 'High-Power', 5: 'Unlimited' };
const EXTRA_TURN = /\btakes? (an|one|two|three|x|that many) extra turns?\b/i;
const EXAMPLE = `Commander
1 Krenko, Mob Boss

Deck
1 Sol Ring
1 Mana Vault
1 Gamble
1 Kiki-Jiki, Mirror Breaker
1 Zealous Conscripts
1 Goblin Chieftain
1 Skirk Prospector
92 Mountain`;

const $ = (id) => document.getElementById(id);
const key = (name) => name.split(' //')[0].trim().toLowerCase().replace(/’/g, "'");
let deck = null;

function el(tag, text, attrs = {}) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  Object.assign(node, attrs);
  return node;
}

function list(items) {
  const ul = el('ul');
  items.forEach((item) => ul.append(item instanceof Node ? item : el('li', item)));
  return ul;
}

function parseList(text) {
  const cards = new Map();
  let section = 'deck';
  let commanderRead = false;
  for (let line of text.split('\n')) {
    line = line.trim();
    // Linha em branco depois do comandante encerra o bloco (lista sem o título "Deck").
    if (!line && commanderRead && ['commander', 'comandante'].includes(section)) section = 'deck';
    if (!line || line.startsWith('//') || line.startsWith('#')) continue;
    const header = line.match(/^(commander|comandante|deck|mainboard|sideboard|maybeboard|considering|tokens|companion)s?\s*(\(\d+\))?\s*:?$/i);
    if (header) { section = header[1].toLowerCase(); continue; }
    if (/^SB:/i.test(line) || ['sideboard', 'maybeboard', 'considering', 'tokens'].includes(section)) continue;
    const commander = section === 'commander' || section === 'comandante' || /\*CMDR\*/i.test(line);
    line = line.replace(/\*[^*]*\*|\^[^^]*\^|\[[^\]]*\]/g, '').trim();
    const match = line.match(/^(?:(\d+)\s*x?\s+)?(.+?)(?:\s+\([A-Za-z0-9]{2,6}\)(?:\s+\S+)?)?$/i);
    if (!match) continue;
    const name = match[2].replace(/\s*\/+\s*/, ' // ').trim();
    const entry = cards.get(key(name)) || { name, qty: 0, commander: false };
    entry.qty += Number(match[1] || 1);
    entry.commander = entry.commander || commander;
    cards.set(key(name), entry);
    commanderRead = commanderRead || commander;
  }
  return cards;
}

async function lookup(cards) {
  const entries = [...cards.entries()];
  const found = [];
  const missing = [];
  for (let i = 0; i < entries.length; i += 75) {
    const chunk = entries.slice(i, i + 75);
    const response = await fetch('https://api.scryfall.com/cards/collection', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ identifiers: chunk.map(([k]) => ({ name: k })) }),
    });
    if (!response.ok) throw new Error(`Scryfall respondeu ${response.status}`);
    const data = await response.json();
    const byKey = new Map(data.data.map((card) => [key(card.name), card]));
    for (const [k, entry] of chunk) {
      const card = byKey.get(k);
      if (card) found.push({ ...entry, card });
      else missing.push(entry.name);
    }
    if (i + 75 < entries.length) await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return { found, missing };
}

async function loadJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`não consegui carregar ${path}`);
  return response.json();
}

async function analyze(text) {
  const cards = parseList(text);
  if (!cards.size) throw new Error('Cole uma lista primeiro.');
  const [{ found, missing }, combos, mld] = await Promise.all([lookup(cards), loadJson('combos.json'), loadJson('mld.json')]);
  const present = new Map(found.map((f) => [key(f.card.name), f]));
  const categoryOf = new Map(Object.entries(CATEGORIES).flatMap(([category, names]) => names.map((n) => [key(n), category])));
  const mldKeys = new Set(mld.map(key));
  const hasCommander = found.some((f) => f.commander);
  const oracle = (card) => card.oracle_text || (card.card_faces || []).map((face) => face.oracle_text).join('\n');

  return {
    total: [...cards.values()].reduce((sum, c) => sum + c.qty, 0),
    missing,
    commanders: found.filter((f) => f.commander).map((f) => f.card.name),
    banned: found.filter((f) => f.card.legalities.commander !== 'legal').map((f) => f.card.name),
    gameChangers: found.filter((f) => f.card.game_changer).map((f) => ({ name: f.card.name, category: categoryOf.get(key(f.card.name)) || 'Sem categoria' })),
    extraTurns: found.filter((f) => EXTRA_TURN.test(oracle(f.card))).map((f) => ({ name: f.card.name, qty: f.qty })),
    mld: found.filter((f) => mldKeys.has(key(f.card.name))).map((f) => f.card.name),
    debatable: found.filter((f) => Object.hasOwn(DEBATABLE, f.card.name)).map((f) => f.card.name),
    combos: combos
      .filter(([a, b, , , needs]) => present.has(key(a)) && present.has(key(b))
        && (!hasCommander || needs.every((n) => present.get(key(n))?.commander)))
      .map(([a, b, results, id, needs]) => ({ a, b, results, id, needs: hasCommander ? [] : needs })),
  };
}

/** Bracket mínimo que as regras permitem, com cada motivo. */
function evaluate(d, recur) {
  const fast = d.gameChangers.filter((c) => c.category === 'Fast mana permanente');
  const gc = d.gameChangers.length;
  const turns = d.extraTurns.reduce((sum, c) => sum + c.qty, 0);
  const reasons = [];
  const add = (level, title, items) => reasons.push({ level, title, items });
  const gcItems = d.gameChangers.map((c) => `${c.name} (${c.category})`);

  if (d.mld.length) add(5, 'Destruição ou travamento de terrenos em massa só cabe no 5', d.mld);
  if (gc > 6) add(5, `${gc} Game Changers: o bracket 4 aceita até 6`, gcItems);
  else if (gc > 3) add(4, `${gc} Game Changers: o bracket 3 aceita até 3`, gcItems);
  else if (gc) add(3, `${gc} Game Changer(s): brackets 1 e 2 não aceitam`, gcItems);
  if (fast.length > 3) add(5, `${fast.length} cartas de fast mana: o bracket 4 aceita até 3`, fast.map((c) => c.name));
  else if (fast.length) add(4, 'Fast mana permanente começa no bracket 4', fast.map((c) => c.name));
  if (d.combos.length) add(4, `${d.combos.length} combo(s) de duas cartas: não entram nos brackets 1 a 3`, d.combos.map(comboItem));
  if (turns > 1) add(4, `${turns} cartas de turno extra: até o 3, a intenção é no máximo um turno extra`, d.extraTurns.map((c) => c.name));
  else if (turns && recur) add(4, 'Turno extra com recursão ou cópia: sobe para o 4', d.extraTurns.map((c) => c.name));

  return { min: Math.max(1, ...reasons.map((r) => r.level)), reasons: reasons.sort((a, b) => b.level - a.level), fast, turns };
}

function comboItem(combo) {
  const li = el('li');
  li.append(el('a', `${combo.a} + ${combo.b}`, { href: `https://commanderspellbook.com/combo/${combo.id}/`, target: '_blank', rel: 'noopener' }));
  li.append(document.createTextNode(`: ${combo.results.join(', ')}${combo.needs.length ? ` (só se ${combo.needs.join(' e ')} for o comandante)` : ''}`));
  return li;
}

function lowerAdvice(d, level, result) {
  const out = [];
  const gc = d.gameChangers.length;
  const block = (title, items) => { if (items.length) out.push(el('h4', title), list(items)); };
  if (level === 5) {
    const steps = [];
    if (d.mld.length) steps.push(`Tirar: ${d.mld.join(', ')}`);
    if (gc > 6) steps.push(`Tirar pelo menos ${gc - 6} Game Changer(s)`);
    if (result.fast.length > 3) steps.push(`Tirar pelo menos ${result.fast.length - 3} carta(s) de fast mana`);
    block('Para o 4', steps);
  }
  if (level >= 4) {
    const steps = [];
    if (d.mld.length) steps.push(`Tirar: ${d.mld.join(', ')}`);
    if (result.fast.length) steps.push(`Tirar o fast mana: ${result.fast.map((c) => c.name).join(', ')}`);
    d.combos.forEach((c) => steps.push(`Quebrar o combo: tirar ${c.a} ou ${c.b}`));
    if (result.turns > 1) steps.push('Deixar só uma carta de turno extra');
    const rest = gc - result.fast.length;
    if (rest > 3) steps.push(`Além do fast mana, tirar ${rest - 3} Game Changer(s)`);
    block('Para o 3', steps);
  }
  if (level === 3 && gc) block('Para o 2', [`Tirar as Game Changers: ${d.gameChangers.map((c) => c.name).join(', ')}`]);
  return out;
}

function render() {
  const speed = Number($('q-speed').value);
  const recur = $('q-recur').checked;
  const result = evaluate(deck, recur);
  const byIntent = $('q-max').checked ? 5 : speed;
  let level = Math.max(result.min, byIntent);
  let label = String(level);
  if (level <= 2) {
    if ($('q-theme').checked && level === 1) label = '1';
    else if (!$('q-theme').checked && !speed) { label = '1–2'; level = 2; }
    else { level = 2; label = '2'; }
  }

  $('level').textContent = label;
  $('name').textContent = label === '1–2' ? 'Exhibition ou Battlecruiser' : NAMES[Number(label)];
  $('summary').textContent = byIntent > result.min
    ? `Pelas cartas, o mínimo seria ${result.min <= 2 ? '1 ou 2' : result.min}. Pelo jeito que você diz que ele joga, combina mais com o ${label}.`
    : 'Este é o bracket mínimo que as cartas da lista permitem.';

  const warnings = [];
  if (deck.banned.length) warnings.push(`Não legal no Commander: ${deck.banned.join(', ')}. Bracket 1 pode liberar algo, se a mesa concordar.`);
  if (deck.missing.length) warnings.push(`Não reconheci ${deck.missing.length} carta(s), então o resultado está incompleto: ${deck.missing.join(', ')}. Use o nome em inglês.`);
  if (deck.total !== 100) warnings.push(`A lista tem ${deck.total} cartas. Um deck de Commander tem 100.`);
  if (!deck.commanders.length) warnings.push('Não identifiquei o comandante. Coloque-o abaixo de uma linha "Commander".');
  deck.debatable.forEach((name) => warnings.push(`Para conversar na mesa: ${name} ${DEBATABLE[name]}. Pode ser visto como Mass Land Denial, que só entra no bracket 5 se a mesa não liberar. Isso não mudou o resultado acima.`));
  $('warnings').replaceChildren(...warnings.map((w) => el('div', w, { className: 'warn' })));

  const reasons = result.reasons.flatMap((r) => [el('h4', `Bracket ${r.level}: ${r.title}`), list(r.items)]);
  if (!reasons.length) reasons.push(el('p', 'Não encontrei Game Changers, combos de duas cartas, turnos extras repetidos nem destruição de terrenos em massa.'));
  if (result.turns === 1 && !recur) reasons.push(el('p', `Um turno extra (${deck.extraTurns[0].name}) pode ficar em qualquer bracket, desde que você não pretenda repetir.`));
  $('reasons').replaceChildren(...reasons);

  const lower = lowerAdvice(deck, result.min, result);
  $('lower-card').hidden = !lower.length;
  $('lower').replaceChildren(...lower);
}

$('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('go').disabled = true;
  $('status').textContent = 'Lendo as cartas…';
  $('result').hidden = true;
  try {
    deck = await analyze($('list').value);
    $('q-recur').checked = false;
    $('q-recur-row').hidden = deck.extraTurns.reduce((sum, c) => sum + c.qty, 0) !== 1;
    render();
    $('result').hidden = false;
    $('status').textContent = '';
    $('result').scrollIntoView({ behavior: 'smooth' });
  } catch (error) {
    $('status').textContent = `Não deu certo: ${error.message}`;
  } finally {
    $('go').disabled = false;
  }
});

['q-speed', 'q-theme', 'q-max', 'q-recur'].forEach((id) => $(id).addEventListener('change', render));
$('example').addEventListener('click', () => { $('list').value = EXAMPLE; });
