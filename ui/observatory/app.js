// Observatório do MANDATO — página de depuração (lê a API; nunca muda o estado sem comando).
const $ = (s) => document.querySelector(s);
const api = async (path, opts) => (await fetch(path, opts)).json();
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let countries = [];
let lodFilter = '';
let selected = null;

const ATTR = { oratory: 'Oratória', articulation: 'Articulação', management: 'Gestão', emotionalIntelligence: 'Int. emocional', coldness: 'Frieza', intellect: 'Intelecto', charisma: 'Carisma' };

function person(p, extra = '') {
  if (!p) return '<span class="muted">vago</span>';
  return `<a class="person" data-id="${p.id}">${esc(p.name)}</a> <span class="muted">(${p.age})</span>${extra}`;
}

async function loadSummary() {
  const s = await api('/api/summary');
  $('#clock').textContent = `${s.date} · turno ${s.turn}`;
  const stat = (v, l) => `<div class="stat"><b>${v}</b><small>${l}</small></div>`;
  $('#stats').innerHTML = [
    stat(s.countries, `países (A ${s.lod.A} · B ${s.lod.B} · C ${s.lod.C})`),
    stat(s.charactersAlive.toLocaleString('pt-BR'), 'personagens vivos'),
    stat(`${s.seatsFilled}/${s.seats}`, `cargos ocupados${s.seatsActing ? ` · ${s.seatsActing} interinos` : ''}`),
    stat(s.favorsOpen.toLocaleString('pt-BR'), 'favores em aberto'),
    stat(s.graveyard, 'no cemitério'),
    stat(Object.keys(s.clampHits).length ? Object.entries(s.clampHits).map(([k, v]) => `${k}:${v}`).join(' ') : '0', 'batidas em limites'),
    s.player ? stat(esc(s.player.name), `jogador · ${esc(s.player.roleName)}`) : '',
  ].join('');
}

function renderCountries() {
  const q = $('#filter').value.trim().toLowerCase();
  const list = countries.filter((c) => (!lodFilter || c.lod === lodFilter) && (!q || `${c.id} ${c.name} ${c.regime}`.toLowerCase().includes(q)));
  $('#country-list').innerHTML = list.map((c) => `<li data-id="${c.id}" class="${c.id === selected ? 'sel' : ''}"><span class="iso">${c.id}</span><span>${esc(c.name)}</span><span class="lod ${c.lod}">${c.lod}</span></li>`).join('');
}

async function loadCountries() { countries = await api('/api/countries'); renderCountries(); }

async function openCountry(id) {
  selected = id;
  renderCountries();
  const v = await api(`/api/country/${id}`);
  const e = v.economy;
  const kv = (l, x) => `<div><small>${l}</small>${x}</div>`;
  const rows = v.seats.map((s) => {
    const tags = [
      s.acting ? `<span class="tag acting">interino: ${esc(s.acting.name)}${s.interimUntil ? ` até ${s.interimUntil}` : ''}</span>` : '',
      s.elect ? `<span class="tag elect">eleito: ${esc(s.elect.name)} · posse ${s.inauguration}</span>` : '',
      s.consecutiveTerms > 1 ? `<span class="tag">${s.consecutiveTerms}º mandato</span>` : '',
    ].join('');
    return `<tr><td>${esc(s.title)}</td><td>${person(s.holder)}${tags}</td><td class="muted">${s.termEnds ?? '—'}</td><td><span class="bar" style="width:${s.performance * 0.5}px"></span> ${s.performance}</td></tr>`;
  }).join('');
  $('#detail').innerHTML = `
    <h2>${esc(v.name)} <span class="lod ${v.lod}">LOD ${v.lod}</span></h2>
    <div class="muted">${esc(v.regime)} · capital: ${esc(v.capital ?? '—')} · ${esc(v.legislature.lower.name)} (${v.legislature.lower.seats} cadeiras)</div>
    <h3>Economia</h3>
    <div class="kv">${kv('PIB', `US$ ${Math.round(e.gdpRealUsdBn).toLocaleString('pt-BR')} bi`)}${kv('Crescimento', pct(e.growth))}${kv('Inflação', pct(e.inflation))}${kv('Juros', pct(e.policyRate))}${kv('Desemprego', pct(e.unemployment))}${kv('Dívida/PIB', pct(e.debtToGdp))}${kv('População', `${v.populationM.toFixed(1)} mi`)}${kv('Espírito do tempo', `<span class="ideo">e ${v.zeitgeist.economic.toFixed(2)} · s ${v.zeitgeist.social.toFixed(2)} · n ${v.zeitgeist.national.toFixed(2)}</span>`)}</div>
    <h3>Calendário</h3>
    <div class="muted">${v.elections.map((x) => `${x.id} (${x.system}): ${x.next}`).join(' · ') || 'sem pleitos populares'}</div>
    <h3>Cargos</h3>
    <table><thead><tr><th>Cargo</th><th>Ocupante</th><th>Mandato até</th><th>Desempenho</th></tr></thead><tbody>${rows}</tbody></table>
    ${v.generated.length ? `<p class="muted">Gerado por regra (LOD): ${v.generated.join(', ')}</p>` : ''}`;
  if ($('#ev-scope').value === 'country') loadEvents();
}

async function loadEvents() {
  const scope = $('#ev-scope').value === 'country' && selected ? `&country=${selected}` : '';
  const list = await api(`/api/events?min=0.35&limit=120${scope}`);
  $('#event-list').innerHTML = list.reverse().map((e) => {
    const who = e.data.characterId ? ` <a class="person" data-id="${e.data.characterId}">${esc(e.data.characterId)}</a>` : '';
    const what = Object.entries(e.data).filter(([k]) => !['characterId', 'seatId'].includes(k)).map(([k, x]) => `${k}=${esc(typeof x === 'object' ? JSON.stringify(x) : typeof x === 'number' && !Number.isInteger(x) ? x.toFixed(2) : x)}`).join(' ');
    return `<li><span class="t">${e.date}</span>${e.countryId ? `<span class="iso">${e.countryId}</span> ` : ''}<span class="ty">${e.type}</span>${who}<div class="muted">${what}</div></li>`;
  }).join('');
}

async function openPerson(id) {
  const v = await api(`/api/character/${id}`);
  if (v.error) return;
  const attrs = Object.entries(v.attributes).map(([k, x]) => `<div><small>${ATTR[k] ?? k}</small><span class="bar" style="width:${x}px"></span> ${x}</div>`).join('');
  const rel = v.relations.map((r) => `<li>${person(r.person)} opinião ${Math.round(r.opinion)} · confiança ${Math.round(r.trust)}${r.grudge > 5 ? ` · rancor ${Math.round(r.grudge)}` : ''}</li>`).join('');
  const fav = v.favors.map((f) => `<li>${f.owedToMe ? 'a receber de' : 'deve a'} ${person(f.other)} — ${f.weight} (${esc(f.description)})</li>`).join('');
  $('#person-body').innerHTML = `
    <h2>${esc(v.name)} <span class="muted">${v.age} anos · ${v.sex === 'f' ? 'F' : 'M'} · ${v.countryId}</span></h2>
    <div>${v.seat ? esc(v.seat.title) : esc(v.roleName)} · trilha ${esc(v.track ?? '—')} · origem ${v.originClass}${v.alive ? '' : ` · <b>morto(a)</b> em ${v.death.date} (${esc(v.death.cause)})`}</div>
    <h3>Atributos</h3><div class="kv">${attrs}</div>
    <h3>Traços</h3><div>${v.traits.map((t) => `<span class="tag ${t.hidden ? 'hidden' : ''}">${esc(t.name)}${t.hidden ? ' (oculto)' : ''}</span>`).join(' ') || '—'}</div>
    <h3>Estado</h3><div class="kv"><div><small>Saúde</small>${v.health}</div><div><small>Estresse</small>${v.stress}</div><div><small>Popularidade</small>${v.popularity}</div><div><small>Notoriedade</small>${v.notoriety}</div><div><small>Cred. internacional</small>${v.intlCredibility}</div><div><small>Patrimônio</small>US$ ${v.wealthK.toLocaleString('pt-BR')} mil</div><div><small>Ideologia</small><span class="ideo">e ${v.ideology.economic.toFixed(2)} s ${v.ideology.social.toFixed(2)} n ${v.ideology.national.toFixed(2)}</span></div></div>
    <h3>Família</h3><div>${[v.spouse ? `Cônjuge: ${person(v.spouse)}` : '', v.children.length ? `Filhos: ${v.children.map((c) => person(c)).join(', ')}` : '', v.parents.length ? `Pais: ${v.parents.map((c) => person(c)).join(', ')}` : '', v.familySummary ? `<span class="muted">(resumo) ${v.familySummary.married ? 'casado(a)' : 'solteiro(a)'}, ${v.familySummary.children} filho(s)</span>` : ''].filter(Boolean).join('<br>') || '—'}</div>
    <h3>Relações</h3><ul>${rel || '<li class="muted">—</li>'}</ul>
    <h3>Livro de Favores</h3><ul>${fav || '<li class="muted">—</li>'}</ul>
    <h3>Carreira</h3><ol>${v.career.map((c) => `<li>${esc(c.role)} (${c.countryId}) ${c.from} – ${c.to ?? 'hoje'}</li>`).join('')}</ol>`;
  $('#person').showModal();
}

document.addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-id]');
  if (t?.matches('#country-list li')) openCountry(t.dataset.id);
  else if (t?.matches('a.person')) openPerson(t.dataset.id);
});
document.querySelectorAll('.controls button').forEach((b) => b.addEventListener('click', async () => {
  document.querySelectorAll('.controls button').forEach((x) => (x.disabled = true));
  await api('/api/advance', { method: 'POST', body: JSON.stringify({ turns: Number(b.dataset.turns) }) });
  document.querySelectorAll('.controls button').forEach((x) => (x.disabled = false));
  await Promise.all([loadSummary(), loadCountries(), loadEvents(), selected ? openCountry(selected) : null]);
}));
document.querySelectorAll('.lod-tabs button').forEach((b) => b.addEventListener('click', () => {
  lodFilter = b.dataset.lod;
  document.querySelectorAll('.lod-tabs button').forEach((x) => x.classList.toggle('active', x === b));
  renderCountries();
}));
$('#filter').addEventListener('input', renderCountries);
$('#ev-scope').addEventListener('change', loadEvents);

await Promise.all([loadSummary(), loadCountries(), loadEvents()]);
openCountry('BRA');
