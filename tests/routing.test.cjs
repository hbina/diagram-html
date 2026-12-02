const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { buildGraph } = require('../index.js');
const script = fs.readFileSync(path.join(__dirname, '../index.js'), 'utf8');
const fixture = fs.readFileSync(path.join(__dirname, 'fixtures/owner-flowchart.mmd'), 'utf8');
const bidirectionalFixture = fs.readFileSync(path.join(__dirname, 'fixtures/bidirectional-flowchart.mmd'), 'utf8');
const ethernetFixture = fs.readFileSync(path.join(__dirname, 'fixtures/ethernet-flowchart.mmd'), 'utf8');
const stateFixture = fs.readFileSync(path.join(__dirname, 'fixtures/task-state.mmd'), 'utf8');
const ethCoreFixture = fs.readFileSync(path.join(__dirname, 'fixtures/eth-core-flowchart.mmd'), 'utf8');
const sequenceFixture = fs.readFileSync(path.join(__dirname, 'fixtures/agent-sequence.mmd'), 'utf8');
const recallFixture = fs.readFileSync(path.join(__dirname, 'fixtures/recall-flowchart.mmd'), 'utf8');
const pipelineFixture = fs.readFileSync(path.join(__dirname, 'fixtures/pipeline-flowchart.mmd'), 'utf8');
const transformerFixture = fs.readFileSync(path.join(__dirname, 'fixtures/transformer-flowchart.mmd'), 'utf8');
let checked = 0;
function verify(source) {
  const graph = buildGraph(source);
  for (const edge of graph.edges) {
    assert(edge.points.length >= 2);
    const from = graph.nodes[edge.from], to = graph.nodes[edge.to];
    const start = edge.points[0], next = edge.points[1], end = edge.points.at(-1), previous = edge.points.at(-2);
    // Inputs merge on the leading face, outputs on the trailing face.
    // This also applies when cycles put both endpoints in the same layer.
    if (graph.direction === 'LR') {
      assert(Math.abs(start.x - (from.x + from.w)) < 1e-7); assert(Math.abs(end.x - (to.x)) < 1e-7);
      assert(next.x > start.x && previous.x < end.x);
    } else if (graph.direction === 'RL') {
      assert(Math.abs(start.x - (from.x)) < 1e-7); assert(Math.abs(end.x - (to.x + to.w)) < 1e-7);
      assert(next.x < start.x && previous.x > end.x);
    } else if (graph.direction === 'BT') {
      assert(Math.abs(start.y - (from.y)) < 1e-7); assert(Math.abs(end.y - (to.y + to.h)) < 1e-7);
      assert(next.y < start.y && previous.y > end.y);
    } else {
      assert(Math.abs(start.y - (from.y + from.h)) < 1e-7); assert(Math.abs(end.y - (to.y)) < 1e-7);
      assert(next.y > start.y && previous.y < end.y);
    }
    for (let i = 1; i < edge.points.length; i++) {
      const a = edge.points[i - 1], b = edge.points[i];
      assert(a.x === b.x || a.y === b.y, 'Each segment must be orthogonal');
      assert(a.x !== b.x || a.y !== b.y, 'Segments must have length');
      for (const p of [a, b]) {
        assert(p.x >= 0 && p.x <= graph.width && p.y >= 0 && p.y <= graph.height, 'Route must fit in diagram bounds');
      }
      for (const node of graph.nodes) {
        const epsilon = 1e-7;
        const crosses = a.x === b.x
          ? a.x > node.x + epsilon && a.x < node.x + node.w - epsilon && Math.max(a.y, b.y) > node.y + epsilon && Math.min(a.y, b.y) < node.y + node.h - epsilon
          : a.y > node.y + epsilon && a.y < node.y + node.h - epsilon && Math.max(a.x, b.x) > node.x + epsilon && Math.min(a.x, b.x) < node.x + node.w - epsilon;
        assert(!crosses, `${graph.direction}: ${graph.nodes[edge.from].id} -> ${graph.nodes[edge.to].id} crosses ${node.id}`);
      }
      checked++;
    }
  }
  return graph;
}
for (const direction of ['LR', 'RL', 'TB', 'TD', 'BT']) {
  const transformer = verify(transformerFixture.replace('flowchart TD', 'flowchart ' + direction));
  assert.equal(transformer.direction, direction === 'TD' ? 'TB' : direction);
  assert.equal(transformer.subgraphs[0].direction, 'TB');
  assert.equal(transformer.nodes.length, 16);
  assert.equal(transformer.edges.length, 19);
  assert.equal(transformer.subgraphs.length, 1);
  assert.equal(transformer.nodes.filter(v => v.shape === 'circle').length, 2);
  assert.equal(transformer.nodes.filter(v => v.group === 0).length, 9);
  assert.equal(transformer.edges[7].label, 'Dense (0.6B–32B)');
  assert.equal(transformer.edges[8].label, 'MoE (30B-A3B / 235B-A22B)');
  assert.equal(transformer.edges.filter(e => e.dotted).length, 2);
  const states = verify(stateFixture.replace('stateDiagram-v2', 'stateDiagram-v2\ndirection ' + direction));
  assert.equal(states.nodes.length, 8);
  assert.equal(states.edges.length, 11);
  assert.equal(states.nodes[0].label, 'Interpret task');
  assert.equal(states.edges[1].label, 'Model: Complete');
  assert.equal(states.edges[4].label, 'Owner: Reply');
  assert.equal(states.nodes[states.edges[0].from].shape, 'start');
  const end = states.nodes.findIndex(v => v.shape === 'end');
  assert.equal(states.edges.filter(e => e.to === end).length, 3);
  assert.notEqual(states.edges[0].from, end, 'Start and end must be distinct nodes');
  const insideK = verify(`flowchart ${direction}
subgraph K["Inside K"]
A["TCP configuration register"]
B["Policy checks current row health"]
C["Governor produces start permission"]
D["TCP produces first SOF offer"]
E["Policy qualifies presentation"]
F["Governor qualifies acceptance/completion"]
G["Governor state/counter register"]
A --> B --> C --> D --> E --> F --> G
end`);
  assert.equal(insideK.nodes.length, 7);
  assert.equal(insideK.edges.length, 6);
  const merging = verify(`flowchart ${direction}\na --> center\nb --> center\ncenter --> c\ncenter --> d\nc --> a\ncenter --> center`);
  const inputs = merging.edges.filter(e => merging.nodes[e.to].id === 'center');
  const outputs = merging.edges.filter(e => merging.nodes[e.from].id === 'center');
  for (const edge of inputs) assert.deepEqual(edge.points.at(-1), inputs[0].points.at(-1), 'Inputs must merge at a common port');
  for (const edge of outputs) assert.deepEqual(edge.points[0], outputs[0].points[0], 'Outputs must split from a common port');
  assert.notDeepEqual(inputs[0].points.at(-1), outputs[0].points[0], 'Input and output ports must be separate');
  const ethernet = verify(ethernetFixture.replace('flowchart TD', 'flowchart ' + direction));
  assert.equal(ethernet.subgraphs.length, 4);
  assert.equal(ethernet.nodes.filter(v => v.style?.fill === '#fff3cd').length, 15);
  assert.equal(ethernet.nodes.filter(v => v.style?.fill === '#eef1f5').length, 9);
  assert.equal(ethernet.edges[1].label, 'TCP packets and exchange replies');
  for (const [i, group] of ethernet.subgraphs.entries()) {
    assert(group.x >= 0 && group.y >= 0 && group.x + group.w <= ethernet.width && group.y + group.h <= ethernet.height);
    for (const node of ethernet.nodes.filter(v => v.group === i)) {
      assert(node.x >= group.x && node.y >= group.y + 30 && node.x + node.w <= group.x + group.w && node.y + node.h <= group.y + group.h);
    }
    for (const other of ethernet.subgraphs.slice(i + 1)) {
      assert(group.x + group.w <= other.x || other.x + other.w <= group.x || group.y + group.h <= other.y || other.y + other.h <= group.y, 'Sibling groups must not overlap');
    }
  }
  const bidirectional = verify(bidirectionalFixture.replace('flowchart LR', 'flowchart ' + direction));
  assert.equal(bidirectional.nodes.length, 7);
  assert.equal(bidirectional.edges.length, 6);
  assert.equal(bidirectional.nodes[0].label, 'Configuration master / decoder');
  for (const [i, edge] of bidirectional.edges.entries()) {
    assert.equal(edge.from, i);
    assert.equal(edge.to, i + 1);
    assert.equal(edge.startArrow, true);
    assert.equal(edge.arrow, true);
    const a = bidirectional.nodes[edge.from], b = bidirectional.nodes[edge.to];
    if (direction === 'LR') assert(a.x < b.x);
    else if (direction === 'RL') assert(a.x > b.x);
    else if (direction === 'BT') assert(a.y > b.y);
    else assert(a.y < b.y);
  }
  verify(fixture.replace('flowchart TD', 'flowchart ' + direction));
  const ethCore = verify(ethCoreFixture.replace('flowchart LR', 'flowchart ' + direction));
  assert.equal(ethCore.nodes.length, 5);
  assert.equal(ethCore.edges.length, 6);
  assert.equal(ethCore.nodes.filter(v => v.group === 0).length, 3);
  verify(`flowchart ${direction}\na[Start] --> b{Decision}\nb --> c("Round")\nc --> d[Finish]\na --> d\nb --> b\nx --> y\ny --> x\nx --> x`);
  // Long labels create different node heights; cycles and disconnected nodes
  // exercise channels alongside both wide and tall blocks.
  let source = `flowchart ${direction}\n`;
  for (let i = 0; i < 80; i++) source += `n${i}${i % 3 === 0 ? '{' : '['}"${'Long node label '.repeat(i % 7 + 1)}"${i % 3 === 0 ? '}' : ']'}\n`;
  for (let i = 0; i < 75; i++) {
    source += `n${i} --> n${i + 1}\n`;
    if (i % 4 === 0) source += `n${i} --> n${i + 4}\n`;
    if (i % 9 === 0) source += `n${i + 2} --> n${i}\nn${i} --> n${i}\n`;
  }
  verify(source);
}
const example = verify(fixture);
assert.equal(example.nodes.length, 17);
assert.equal(example.edges.length, 30);
const mixed = verify('flowchart LR\na-b<-->|request / reply|b_c-->c---d-.->e; e<-->e %% loop');
assert.equal(mixed.nodes[0].id, 'a-b');
assert.equal(mixed.edges[0].label, 'request / reply');
assert.deepEqual(Array.from(mixed.edges, e => [e.startArrow, e.arrow, e.dotted]), [
  [true, true, false], [false, true, false], [false, false, false], [false, true, true], [true, true, false]
]);
assert.throws(() => buildGraph('---\nmaxEdges: 1\n---\nflowchart LR\na<-->b<-->c'), /Edge count exceeds maxEdges/);

// Exercise the SVG renderer so parsing support also produces both arrowheads.
const elements = [];
function element(tag, attrs = {}) {
  const result = { tag, attrs, children: [], append(...children) { this.children.push(...children); }, setAttribute(key, value) { this.attrs[key] = value; } };
  elements.push(result);
  return result;
}
const draw = vm.runInNewContext(script.slice(script.indexOf('  function draw('), script.indexOf('  function stop(')) + '\ndraw;', {
  document: { createDocumentFragment: () => element('fragment') }, el: element,
  scene: { replaceChildren() {} }, $: () => ({}), selectNode() {}, fit() {}, selectedId: null
});
const transformer = verify(transformerFixture);
draw(transformer);
assert.equal(elements.filter(e => e.tag === 'circle').length, 2);
assert.equal(elements.filter(e => e.tag === 'path' && 'data-edge' in e.attrs).length, 19);
const stopPrompt = transformer.nodes.find(v => v.id === 'ForceEnd');
assert.deepEqual(stopPrompt.lines, ["Insert: '...give solution", 'now.', "</think>'"]);
assert(transformer.nodes.find(v => v.id === 'Gen').lines.join(' ').includes('<think>...</think>'));
assert.throws(() => buildGraph('flowchart TB\na(("label")'), /Expected \)\) after circle label/);
assert.throws(() => buildGraph('flowchart TB\na -- "label" b'), /Expected labeled edge/);
const localDirection = verify('flowchart TB\nsubgraph g\ndirection LR\na --> b\nend\nb --> c');
assert.equal(localDirection.direction, 'TB');
assert.equal(localDirection.subgraphs[0].direction, 'LR');
assert.throws(() => buildGraph('flowchart TB\nsubgraph g\ndirection invalid\na\nend'), /Expected direction/);
verify('flowchart TB\na -- plain label --> b -- "quoted --> label" --> c');
elements.length = 0;
draw(mixed);
const paths = elements.filter(e => e.tag === 'path' && 'data-edge' in e.attrs);
assert.equal(paths.length, mixed.edges.length);
for (const [i, path] of paths.entries()) {
  assert.equal(path.attrs['marker-start'], mixed.edges[i].startArrow ? 'url(#arrow)' : undefined);
  assert.equal(path.attrs['marker-end'], mixed.edges[i].arrow ? 'url(#arrow)' : undefined);
}
assert.equal(elements.find(e => e.tag === 'marker').attrs.orient, 'auto-start-reverse');
const states = verify(stateFixture);
assert.equal(states.direction, 'TB');
elements.length = 0;
draw(states);
const stateNodes = elements.filter(e => e.attrs['data-node'] !== undefined);
assert.equal(stateNodes.filter(e => e.children.some(c => c.tag === 'circle')).length, 2);
assert.equal(elements.filter(e => e.tag === 'path' && 'data-edge' in e.attrs).length, 11);
assert(elements.some(e => e.tag === 'text' && e.attrs['data-edge'] === 1));
for (const node of stateNodes) {
  node.getAttribute = key => node.attrs[key];
  node.querySelector = () => node.children.find(child => ['rect', 'polygon', 'circle'].includes(child.tag));
}
const selectState = vm.runInNewContext(script.slice(script.indexOf('  function selectNode('), script.indexOf('  function draw(')) + '\nselectNode;', {
  current: states, selectedId: null, Set,
  scene: { querySelectorAll: selector => selector === '[data-node]' ? stateNodes : [] }
});
selectState(states.nodes.find(v => v.shape === 'start').id);
selectState(null);
// Cylinders, entities and line breaks in node, edge and subgraph labels.
const ethCore = verify(ethCoreFixture);
const bram = ethCore.nodes.find(v => v.id === 'bram');
assert.equal(bram.shape, 'cylinder');
assert.deepEqual(bram.lines, ['BRAM', 'dout = mem[addr]', '1-cycle latency']);
assert.deepEqual(ethCore.nodes[0].lines, ['State registers', 'state <= next_state']);
assert.equal(ethCore.edges[2].label, 'ram_addr, ram_en,\nram_we, ram_din');
assert.equal(ethCore.subgraphs[0].label, 'eth_core.v (clocked, eth_rx_clk)');
elements.length = 0;
draw(ethCore);
const bramNode = elements.find(e => e.attrs['data-node'] === ethCore.nodes.indexOf(bram));
assert.deepEqual(bramNode.children.map(c => c.tag), ['title', 'path', 'text'], 'Cylinder draws one outline path');
const bramLabel = elements.find(e => e.tag === 'text' && e.attrs['data-edge'] === 2);
assert.deepEqual(bramLabel.children.map(c => c.tag), ['tspan', 'tspan']);
const breaks = verify('flowchart LR\na["one</br>two<BR>three<br />four\\nfive"] -->|"x</br>y"| b[(plain)]\nsubgraph g["A<br/>B &amp; C"]\nb\nend');
assert.deepEqual(breaks.nodes[0].lines, ['one', 'two', 'three', 'four', 'five']);
assert.equal(breaks.edges[0].label, 'x\ny');
assert.equal(breaks.nodes[1].shape, 'cylinder');
assert.equal(breaks.subgraphs[0].label, 'A B & C');
const entities = verify('flowchart LR\na["&lt;br/&gt; #lt;tag#gt; &amp;lt; #60; &#62; &unknown; #constructor; #quot;q#quot;"]');
assert.equal(entities.nodes[0].label, '<br/> <tag> &lt; < &> &unknown; #constructor; "q"');
assert.throws(() => buildGraph('flowchart LR\na[("open")'), /Expected \)\] after cylinder label/);
const descriptions = verify('stateDiagram-v2\na-->b: first; second#58; &#60;safe#62;\nb: Updated description\nstate "Quoted \\"label\\"" as a');
assert.equal(descriptions.nodes[0].label, 'Quoted "label"');
assert.equal(descriptions.nodes[1].label, 'Updated description');
assert.equal(descriptions.edges[0].label, 'first; second: &<safe>');
assert.throws(() => buildGraph('---\nmaxEdges: 1\n---\nstateDiagram-v2\na --> b\nb --> c'), /Edge count exceeds maxEdges/);
assert.throws(() => buildGraph('stateDiagram-v2\nstate Composite {\na --> b\n}'), /Line 2: Unsupported state diagram syntax/);
const ethernet = verify(ethernetFixture);
elements.length = 0;
draw(ethernet);
assert.equal(elements.filter(e => e.attrs['data-subgraph']).length, 4);
assert.equal(elements.filter(e => e.tag === 'rect' && e.attrs.fill === '#fff3cd').length, 15);
assert.equal(elements.filter(e => e.tag === 'text' && e.attrs.fill === '#302400').length, 15);
const renderedNodes = elements.filter(e => e.attrs['data-node'] !== undefined);
for (const node of renderedNodes) {
  node.getAttribute = key => node.attrs[key];
  node.querySelector = () => node.children.find(child => child.tag === 'rect' || child.tag === 'polygon');
}
const selectStyled = vm.runInNewContext(script.slice(script.indexOf('  function selectNode('), script.indexOf('  function draw(')) + '\nselectNode;', {
  current: ethernet, selectedId: null, Set,
  scene: { querySelectorAll: selector => selector === '[data-node]' ? renderedNodes : [] }
});
selectStyled('AS');
selectStyled(null);
for (const [i, node] of renderedNodes.entries()) {
  assert.equal(node.querySelector().attrs.fill, ethernet.nodes[i].style?.fill || '#202f44');
  assert.equal(node.querySelector().attrs.stroke, ethernet.nodes[i].style?.stroke || '#87a9d7');
}
const nested = verify('flowchart TD\nsubgraph outer["Outer"]\na\nsubgraph inner["Inner"]\nb --> c\nend\na --> b\nend\nc --> z\nclass a,b tint; classDef tint fill:gold,color:black;');
assert.equal(nested.subgraphs[1].parent, 0);
assert(nested.subgraphs[1].x > nested.subgraphs[0].x);
assert(nested.subgraphs[1].y > nested.subgraphs[0].y);
assert.equal(nested.nodes[1].style.fill, 'gold');
assert.throws(() => buildGraph('flowchart TD\nsubgraph x\na'), /Unclosed subgraph/);
assert.throws(() => buildGraph('flowchart TD\nend\na'), /Unexpected subgraph end/);
assert.throws(() => buildGraph('flowchart TD\na\nclass a missing'), /Unknown class/);
assert.throws(() => buildGraph('flowchart TD\na\nclassDef bad fill:url(javascript:bad)'), /Supported class properties/);
const external = verify('flowchart TD\nexternal[Outside]\nsubgraph group\na --> external\nend');
assert.equal(external.nodes[0].group, undefined, 'Referencing an external node must not move it into a group');
// Incoming, outgoing and two-way connections color their lines, labels and
// arrowheads together, and clearing selection restores the default appearance.
const highlightGraph = verify('flowchart LR\na -->|incoming| b\nb -->|outgoing| c\nb -->|loop| b\nb <-->|two-way| d\nx -->|unrelated| y');
elements.length = 0;
draw(highlightGraph);
const renderedEdges = elements.filter(e => e.attrs['data-edge'] !== undefined);
for (const edge of renderedEdges) {
  edge.getAttribute = key => edge.attrs[key];
  edge.tagName = edge.tag;
}
const selectEdges = vm.runInNewContext(script.slice(script.indexOf('  function selectNode('), script.indexOf('  function draw(')) + '\nselectNode;', {
  current: highlightGraph, selectedId: null, Set,
  scene: { querySelectorAll: selector => selector === '[data-edge]' ? renderedEdges : [] }
});
selectEdges('b');
const expectedKinds = ['input', 'output', 'both', 'both', null];
const expectedColors = ['#8cb9ff', '#ffc078', '#d6a4ff', '#d6a4ff', '#637c9c'];
for (const edge of renderedEdges) {
  const i = edge.attrs['data-edge'];
  assert.equal(edge.attrs.opacity, i === 4 ? .15 : 1);
  assert.equal(edge.attrs[edge.tag === 'path' ? 'stroke' : 'fill'], edge.tag === 'text' && i === 4 ? '#c3d5ec' : expectedColors[i]);
  if (edge.tag === 'path') {
    assert.equal(edge.attrs['marker-end'], expectedKinds[i] ? `url(#arrow-${expectedKinds[i]})` : 'url(#arrow)');
    if (i === 3) assert.equal(edge.attrs['marker-start'], 'url(#arrow-both)');
  }
}
selectEdges(null);
for (const edge of renderedEdges) {
  assert.equal(edge.attrs.opacity, 1);
  assert.equal(edge.attrs[edge.tag === 'path' ? 'stroke' : 'fill'], edge.tag === 'path' ? '#637c9c' : '#c3d5ec');
  if (edge.tag === 'path') assert.equal(edge.attrs['marker-end'], 'url(#arrow)');
}
{
  const seq = buildGraph(sequenceFixture);
  assert.equal(seq.type, 'sequence');
  assert.deepEqual(seq.nodes.map(v => v.label), ['Inbound worker', 'Agent', 'SQLite', 'llama-server (chat)', 'llama-server (embed)', 'Telegram']);
  assert.equal(seq.edges.length, 21);
  assert.deepEqual(seq.edges.map(e => e.number), Array.from({ length: 21 }, (_, i) => i + 1));
  assert.equal(seq.edges[8].dotted, true, 'L-->>A is a dotted reply');
  assert.equal(seq.edges[9].label, 'guards: no repeated identical call,\ncumulative call/byte limits');
  assert.equal(seq.edges[13].label.split('\n')[1], 'commitment guard (no unbacked "I\'ll remind you")');
  assert.deepEqual(seq.subgraphs.map(f => f.label), ['loop [each round until plain text]', 'alt [has tool_calls]', 'alt [sent]']);
  assert.deepEqual(seq.dividers.map(d => d.label), ['[final content]', '[failed]']);
  const inside = (inner, outer) => inner.x > outer.x && inner.y > outer.y && inner.x + inner.w < outer.x + outer.w && inner.y + inner.h < outer.y + outer.h;
  assert(inside(seq.subgraphs[1], seq.subgraphs[0]), 'Nested alt must sit inside the loop frame');
  // Messages 7-15 are inside the loop, 10-15 inside the nested alt, 19-21 inside the last alt.
  const within = (e, f) => e.points.every(p => p.x > f.x && p.x < f.x + f.w && p.y > f.y && p.y < f.y + f.h);
  seq.edges.forEach((e, i) => {
    assert.equal(within(e, seq.subgraphs[0]), i >= 6 && i <= 14, 'loop membership of message ' + (i + 1));
    assert.equal(within(e, seq.subgraphs[1]), i >= 9 && i <= 14, 'alt membership of message ' + (i + 1));
    assert.equal(within(e, seq.subgraphs[2]), i >= 18, 'alt membership of message ' + (i + 1));
    if (i) assert(e.points[0].y > seq.edges[i - 1].points.at(-1).y, 'Messages flow downward');
  });
  for (let i = 1; i < seq.nodes.length; i++) assert(seq.nodes[i].x > seq.nodes[i - 1].x + seq.nodes[i - 1].w, 'Participants must not overlap');
  for (const v of [...seq.nodes, ...seq.subgraphs]) assert(v.x >= 0 && v.x + v.w <= seq.width && v.y >= 0 && v.y + v.h <= seq.height);
  const noted = buildGraph('sequenceDiagram\n  actor U\n  U->>U: think\n  Note over U,S: spans both\n  opt maybe\n    S--)U: async\n  end');
  assert.equal(noted.nodes[0].shape, 'round');
  assert.equal(noted.notes.length, 1);
  assert(noted.notes[0].x < noted.lifelines[0].x && noted.notes[0].x + noted.notes[0].w > noted.lifelines[1].x);
  assert.throws(() => buildGraph('sequenceDiagram\n  loop x\n  A->>B: hi'), /Line 2: Unclosed loop/);
  assert.throws(() => buildGraph('sequenceDiagram\n  A->>B: hi\n  else no'), /Line 3: else is only valid inside alt/);
  assert.throws(() => buildGraph('sequenceDiagram\n  box Purple\n  end'), /Line 2: Unsupported sequence diagram syntax/);
}
{
  // Quoted labels may continue on the next line; the break reads as a space.
  const recall = verify(recallFixture);
  assert.equal(recall.nodes.length, 12);
  assert.equal(recall.edges.length, 14);
  assert.equal(recall.nodes.find(v => v.id === 'PLAN').label.split('\n').at(-1), '(contract failure → raw message, no keywords)');
  assert.equal(recall.nodes.find(v => v.id === 'RR').label.split('\n').at(-1), 'unknown / duplicate IDs → error');
  assert.throws(() => buildGraph('flowchart LR\n  a["open\n  b --> c'), /Line 2: Unclosed quoted label/);
}
{
  const pipeline = verify(pipelineFixture);
  assert.equal(pipeline.nodes.length, 24);
  assert.equal(pipeline.edges.length, 28);
  assert.equal(pipeline.subgraphs.length, 4);
  assert.deepEqual(pipeline.nodes.filter(v => v.shape === 'subroutine').map(v => v.label), ['llama-server (chat)\nOpenAI-compatible', 'llama-server (embeddings)']);
  assert.throws(() => buildGraph('flowchart LR\n  a[[Label]'), /Line 2: Expected \]\] after subroutine label/);
}
{
  const source = fs.readFileSync(path.join(__dirname, 'fixtures/fpga-flowchart.mmd'), 'utf8');
  const fpga = verify(source);
  assert.equal(fpga.nodes.length, 26);
  assert.equal(fpga.edges.length, 27);
  assert.deepEqual(fpga.subgraphs.map(g => g.id), ['RX', 'CORE', 'TX']);
  const hostIn = fpga.nodes.findIndex(v => v.id === 'HOSTIN');
  const hostOut = fpga.nodes.findIndex(v => v.id === 'HOSTOUT');
  assert.deepEqual(fpga.nodes[hostIn].lines, ['IEX DEEP+ multicast', '(replayed by host)']);
  assert.deepEqual(fpga.nodes[hostOut].lines, ['Host: order frames', 'checked against reference,', 'paper-traded']);
  assert(fpga.edges.some(e => e.from === hostIn && fpga.nodes[e.to].id === 'MII_IN'));
  assert(fpga.edges.some(e => fpga.nodes[e.from].id === 'MII_OUT' && e.to === hostOut));
  for (const direction of ['RL', 'TB', 'BT']) verify(source.replace('flowchart LR', 'flowchart ' + direction));
  elements.length = 0;
  draw(fpga);
  for (const i of [hostIn, hostOut]) {
    const rendered = elements.find(e => e.attrs['data-node'] === i);
    const outline = rendered.children.find(child => child.tag === 'rect');
    assert.equal(fpga.nodes[i].shape, 'stadium');
    assert.equal(outline.attrs.rx, outline.attrs.height / 2);
  }
  assert.equal(verify('flowchart TB\na([Unquoted]) --> b').nodes[0].label, 'Unquoted');
  assert.throws(() => buildGraph('flowchart LR\na(["Open"]'), /Line 2: Expected \]\) after stadium label/);
}
{
  // The Ethernet IR exporter combines inline classes, asymmetric labels and thick feedback arrows.
  const source = `flowchart LR
    param[/"param config: ethernet::Config"/]:::boundary
    input>"input mii<br/>registered"]:::boundary
    param --> logic
    input --> logic
    logic ==>|next| state["state: Bits#lt;32#gt;"]:::reg --> logic
    classDef boundary fill:#eef,stroke:#669
    classDef reg fill:#ddd,stroke:#555`;
  const graph = verify(source);
  assert.deepEqual(graph.nodes.slice(0, 2).map(v => v.shape), ['parallelogram', 'asymmetric']);
  assert.deepEqual(graph.nodes[1].lines, ['input mii', 'registered']);
  assert.deepEqual(graph.nodes[3].style, { fill: '#ddd', stroke: '#555' });
  assert.equal(graph.edges[2].label, 'next');
  assert.equal(graph.edges[2].arrow, true);
  assert.equal(graph.edges[2].thick, true);
  assert.throws(() => buildGraph('flowchart LR\na:::missing'), /Line 2: Unknown class: missing/);
  assert.throws(() => buildGraph('flowchart LR\na:::'), /Line 2: Expected class name/);
  elements.length = 0;
  draw(graph);
  for (const i of [0, 1]) {
    const rendered = elements.find(e => e.attrs['data-node'] === i);
    assert.equal(rendered.children.find(e => e.tag === 'polygon').attrs.fill, '#eef');
    assert.equal(rendered.children.find(e => e.tag === 'text').attrs.fill, '#10141c');
  }
  const feedback = elements.find(e => e.tag === 'path' && e.attrs['data-edge'] === 2);
  assert.equal(feedback.attrs['stroke-width'], 3.4);
  assert.equal(feedback.attrs['marker-end'], 'url(#arrow)');
}
{
  const source = `flowchart LR
    in --> cross{{"cross pointer (Gray)<br/>rx -#gt; core"}}:::boundary --> out
    out --> plain{{Unquoted}}
    classDef boundary fill:#eef,stroke:#669`;
  for (const direction of ['LR', 'RL', 'TB', 'BT']) verify(source.replace('flowchart LR', 'flowchart ' + direction));
  const graph = buildGraph(source);
  assert.deepEqual(graph.nodes[1].lines, ['cross pointer (Gray)', 'rx -> core']);
  assert.equal(graph.nodes[3].label, 'Unquoted');
  assert.throws(() => buildGraph('flowchart LR\na{{"Open"}'), /Line 2: Expected \}\} after hexagon label/);
  elements.length = 0;
  draw(graph);
  const rendered = elements.find(e => e.attrs['data-node'] === 1);
  const outline = rendered.children.find(e => e.tag === 'polygon');
  assert.equal(outline.attrs.points.split(' ').length, 6);
  assert.equal(outline.attrs.fill, '#eef');
}
console.log(`Passed: ${checked} orthogonal segments avoid every block, across all directions, feedback cycles, self-loops, long edges, and varying node sizes.`);
