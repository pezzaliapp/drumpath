/* DrumPath — strumenti e libreria di groove.
   Ogni traccia è una stringa di sedicesimi: x = colpo, X = accento, g = ghost note, . = pausa.
   Il carattere | separa le battute (solo per leggibilità). */

const INSTRUMENTS = [
  { id: 'crash', name: 'Crash',          short: 'CR', color: '#ff8a3d', limb: 'R', key: 'R', kind: 'cym' },
  { id: 'ride',  name: 'Ride',           short: 'RD', color: '#c86cf0', limb: 'R', key: 'L', kind: 'cym' },
  { id: 'hho',   name: 'Hi-hat aperto',  short: 'HO', color: '#ffd77a', limb: 'R', key: 'U', kind: 'cym' },
  { id: 'hhc',   name: 'Hi-hat',         short: 'HH', color: '#f2c14e', limb: 'R', key: 'J', kind: 'cym' },
  { id: 'tom1',  name: 'Tom 1',          short: 'T1', color: '#3fb98a', limb: 'R', key: 'G', kind: 'drum' },
  { id: 'tom2',  name: 'Tom 2',          short: 'T2', color: '#2fa3b0', limb: 'R', key: 'H', kind: 'drum' },
  { id: 'snare', name: 'Rullante',       short: 'SN', color: '#4f8ff7', limb: 'L', key: 'F', kind: 'drum' },
  { id: 'floor', name: 'Timpano',        short: 'FT', color: '#8a6cf0', limb: 'R', key: 'K', kind: 'drum' },
  { id: 'kick',  name: 'Cassa',          short: 'BD', color: '#e8457a', limb: 'RF', key: 'SPACE', kind: 'kick' },
  { id: 'hhp',   name: 'Hi-hat pedale',  short: 'HP', color: '#b89a4a', limb: 'LF', key: 'V', kind: 'pedal' },
];

const LAYERS = {
  base:  { label: 'Cassa + Rullante', ids: ['kick', 'snare'], color: '#e8457a' },
  cym:   { label: 'Piatti',           ids: ['hhc', 'hho', 'ride', 'crash', 'hhp'], color: '#f2c14e' },
  toms:  { label: 'Tom',              ids: ['tom1', 'tom2', 'floor'], color: '#8a6cf0' },
};

const BUILTIN_GROOVES = [
  {
    id: 'pop80', name: 'Pop anni ’80', style: 'Pop · groove dritto da hit radiofonica', bpm: 117, bars: 2, level: 1,
    tracks: {
      hhc:   'x.x.x.x.x.x.x.x.|x.x.x.x.x.x.x...',
      snare: '....x.......x...|....x.......x...',
      kick:  'x.......x.......|x.......x.......',
      floor: '................|..............x.',
    },
    tips: {
      base: 'Piede destro sulla cassa su 1 e 3, mano sinistra sul rullante su 2 e 4.',
      cym: 'Mano destra: hi-hat chiuso su ogni ottavo, leggero e regolare.',
      toms: 'Alla fine del giro la destra lascia l’hi-hat e colpisce il timpano.',
      all: 'Tutto insieme: tieni l’hi-hat costante, è lui che fa “camminare” il groove.',
    },
  },
  {
    id: 'rock', name: 'Rock di base', style: 'Rock · il primo groove da imparare', bpm: 96, bars: 2, level: 1,
    tracks: {
      crash: 'x...............|................',
      hhc:   '..x.x.x.x.x.x.x.|x.x.x.x.x.x.x.x.',
      snare: '....x.......x...|....x.......x...',
      kick:  'x.....x.x.......|x.....x.x.....x.',
    },
    tips: {
      base: 'Cassa su 1, “e” del 2 e 3. Rullante deciso su 2 e 4.',
      cym: 'Crash sull’1 della prima battuta, poi hi-hat in ottavi.',
      all: 'Conta ad alta voce “1 e 2 e 3 e 4 e” mentre suoni.',
    },
  },
  {
    id: 'disco', name: 'Disco four-on-the-floor', style: 'Disco/Dance · cassa su ogni quarto', bpm: 120, bars: 1, level: 1,
    tracks: {
      hhc:   'x...x...x...x...',
      hho:   '..x...x...x...x.',
      snare: '....x.......x...',
      kick:  'x...x...x...x...',
    },
    tips: {
      base: 'Cassa su tutti e quattro i movimenti, rullante su 2 e 4.',
      cym: 'Hi-hat chiuso sui movimenti, aperto sui contrattempi: “ts-tssss”.',
      all: 'Il segreto è l’hi-hat aperto che respira sul contrattempo.',
    },
  },
  {
    id: 'funk', name: 'Funk con ghost notes', style: 'Funk · sedicesimi e note fantasma', bpm: 92, bars: 2, level: 3,
    tracks: {
      hhc:   'XxXxXxXxXxXxXxXx|XxXxXxXxXxXxXxXx',
      snare: '....x..g.g..x..g|....x..g.g..x...',
      kick:  'x.x....x..x.....|x.x....x..x..x..',
    },
    tips: {
      base: 'Le “g” sono ghost notes: sfiora il rullante, quasi non si sentono.',
      cym: 'Hi-hat in sedicesimi a mani alternate, accento sugli ottavi.',
      all: 'Parti lento (70 BPM) e sali: la regolarità conta più della velocità.',
    },
  },
  {
    id: 'halftime', name: 'Half-time', style: 'Pop/Rock moderno · rullante sul 3', bpm: 140, bars: 2, level: 2,
    tracks: {
      hhc:   'x.x.x.x.x.x.x.x.|x.x.x.x.x.x.x.x.',
      snare: '........x.......|........x.......',
      kick:  'x......x..x.....|x.x....x..x.....',
    },
    tips: {
      base: 'Il rullante cade sul 3: il pezzo sembra andare a metà velocità.',
      all: 'Lascia spazio tra i colpi: l’half-time vive di “aria”.',
    },
  },
  {
    id: 'boombap', name: 'Hip-hop boom bap', style: 'Hip-hop · cassa sincopata', bpm: 90, bars: 2, level: 2,
    tracks: {
      hhc:   'x.x.x.x.x.x.x.x.|x.x.x.x.x.x.x.x.',
      hho:   '................|..............x.',
      snare: '....X.......X...|....X.......X...',
      kick:  'x......x..x.....|x.x....x..x.....',
    },
    tips: {
      base: '“Boom” = cassa, “bap” = rullante. Il rullante va accentato.',
      all: 'Rimani leggermente indietro sul tempo per un feel più rilassato.',
    },
  },
  {
    id: 'onedrop', name: 'Reggae one drop', style: 'Reggae · tutto cade sul 3', bpm: 76, bars: 1, level: 2,
    tracks: {
      hhc:   'x.x.x.x.x.x.x.x.',
      snare: '........x.......',
      kick:  '........x.......',
    },
    tips: {
      base: 'Cassa e rullante (meglio cross-stick) insieme, solo sul 3.',
      all: 'Niente sull’1: è il “drop” che dà il nome al ritmo.',
    },
  },
  {
    id: 'bossa', name: 'Bossa nova', style: 'Latin · clave sul cerchio, cassa in due', bpm: 130, bars: 2, level: 3,
    tracks: {
      ride:  'x.x.x.x.x.x.x.x.|x.x.x.x.x.x.x.x.',
      snare: 'x..x..x...x..x..|x..x..x...x..x..',
      kick:  'x..xx..xx..xx..x|x..xx..xx..xx..x',
    },
    tips: {
      base: 'Il rullante (cross-stick) suona la clave, la cassa fa “dum, du-dum”.',
      cym: 'Ride in ottavi, morbido e continuo.',
      all: 'Volume basso, mani rilassate: la bossa si sussurra.',
    },
  },
  {
    id: 'rockfill', name: 'Rock + fill sui tom', style: 'Rock · groove e giro sui tom', bpm: 100, bars: 2, level: 2,
    tracks: {
      crash: 'x...............|................',
      hhc:   '..x.x.x.x.x.x.x.|x.x.x.x.........',
      snare: '....x.......x...|....x...xxxx....',
      tom1:  '................|............xx..',
      floor: '................|..............xx',
      kick:  'x.....x.x.......|x.....x.......x.',
    },
    tips: {
      base: 'Seconda battuta: dal 3 il rullante parte in sedicesimi.',
      toms: 'Il fill scende: rullante → tom → timpano, mani alternate.',
      all: 'Chiudi il fill e riparti con il crash sull’1.',
    },
  },
  {
    id: 'shuffle', name: 'Train beat (country)', style: 'Country · rullante a sedicesimi con accenti', bpm: 108, bars: 1, level: 2,
    tracks: {
      snare: 'gggXgggXgggXgggX',
      kick:  'x.......x.......',
      hhp:   '....x.......x...',
    },
    tips: {
      base: 'Rullante continuo leggero, accento sull’ultimo sedicesimo di ogni movimento.',
      cym: 'Piede sinistro sul pedale dell’hi-hat su 2 e 4.',
      all: 'Pensa a un treno che corre: costante e instancabile.',
    },
  },
];
