import { makeCanvasTexture, mulberry32 } from './util.js';

const rnd = mulberry32(99173);

function speckle(g, w, h, n, alpha = 0.08) {
  for (let i = 0; i < n; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const s = 1 + rnd() * 3;
    const light = rnd() > 0.5;
    g.fillStyle = light ? `rgba(255,255,255,${alpha * rnd()})` : `rgba(0,0,0,${alpha * rnd() * 1.3})`;
    g.fillRect(x, y, s, s * (0.5 + rnd()));
  }
}

function corrugated(base, light, dark, rust) {
  return (g, w, h) => {
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 8) {
      g.fillStyle = light;
      g.fillRect(x, 0, 2, h);
      g.fillStyle = dark;
      g.fillRect(x + 4, 0, 3, h);
    }
    // panel seam
    g.fillStyle = 'rgba(0,0,0,0.22)';
    g.fillRect(0, h - 6, w, 6);
    g.fillRect(0, 0, w, 3);
    // rust streaks
    const r2 = mulberry32(4242);
    for (let i = 0; i < 16; i++) {
      const x = r2() * w;
      const len = 8 + r2() * 40;
      const grad = g.createLinearGradient(0, h - len, 0, h);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, rust);
      g.fillStyle = grad;
      g.fillRect(x, h - len, 2 + r2() * 3, len);
    }
    speckle(g, w, h, 180, 0.09);
  };
}

export function buildTextures() {
  const T = {};

  T.concrete = makeCanvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#b9b6aa';
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, 1500, 0.1);
    g.strokeStyle = 'rgba(30,30,26,0.2)';
    g.lineWidth = 2;
    for (let y = 0; y <= h; y += 128) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(w, y);
      g.stroke();
    }
    for (let x = 0; x <= w; x += 128) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, h);
      g.stroke();
    }
    g.strokeStyle = 'rgba(25,25,22,0.24)';
    g.lineWidth = 1;
    for (let i = 0; i < 7; i++) {
      let x = rnd() * w;
      let y = rnd() * h;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 5; k++) {
        x += (rnd() - 0.5) * 34;
        y += 8 + rnd() * 22;
        g.lineTo(x, y);
      }
      g.stroke();
    }
  });

  T.asphalt = makeCanvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#51534f';
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, 2400, 0.14);
    g.strokeStyle = 'rgba(15,16,15,0.25)';
    g.lineWidth = 1.5;
    for (let i = 0; i < 5; i++) {
      let x = rnd() * w;
      let y = rnd() * h;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 4; k++) {
        x += (rnd() - 0.5) * 50;
        y += 10 + rnd() * 28;
        g.lineTo(x, y);
      }
      g.stroke();
    }
  });

  T.dirt = makeCanvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#75664f';
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, 2000, 0.16);
    for (let i = 0; i < 70; i++) {
      g.fillStyle = `rgba(190,175,150,${0.08 + rnd() * 0.12})`;
      g.beginPath();
      g.ellipse(rnd() * w, rnd() * h, 1 + rnd() * 3, 1 + rnd() * 2, rnd() * 3, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = 'rgba(50,40,28,0.18)';
    g.fillRect(0, 0, 26, h);
    g.fillRect(w / 2 - 13, 0, 26, h);
    g.fillRect(w - 26, 0, 26, h);
  });

  T.hesco = makeCanvasTexture(128, 160, (g, w, h) => {
    g.fillStyle = '#a89977';
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, 700, 0.16);
    // wire mesh
    for (let x = 0; x <= w; x += 16) {
      g.fillStyle = 'rgba(52,45,31,0.7)';
      g.fillRect(x - 1, 0, 2, h);
      g.fillStyle = 'rgba(230,218,188,0.3)';
      g.fillRect(x + 1, 0, 1, h);
    }
    for (let y = 0; y <= h; y += 20) {
      g.fillStyle = 'rgba(52,45,31,0.7)';
      g.fillRect(0, y - 1, w, 2);
      g.fillStyle = 'rgba(230,218,188,0.3)';
      g.fillRect(0, y + 1, w, 1);
    }
    g.fillStyle = 'rgba(40,34,24,0.55)';
    for (let x = 8; x < w; x += 16) {
      for (let y = 10; y < h; y += 20) {
        g.beginPath();
        g.arc(x, y, 2, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.strokeStyle = 'rgba(38,32,22,0.8)';
    g.lineWidth = 5;
    g.strokeRect(0, 0, w, h);
    g.strokeStyle = 'rgba(228,214,180,0.22)';
    g.lineWidth = 1.5;
    g.strokeRect(4, 4, w - 8, h - 8);
  });

  T.corrRust = makeCanvasTexture(256, 128, corrugated('#7a4a38', 'rgba(255,190,150,0.16)', 'rgba(25,10,6,0.32)', 'rgba(98,46,20,0.65)'));
  T.corrBlue = makeCanvasTexture(256, 128, corrugated('#3e5664', 'rgba(180,220,240,0.16)', 'rgba(6,14,20,0.34)', 'rgba(82,55,36,0.55)'));
  T.corrOlive = makeCanvasTexture(256, 128, corrugated('#555b44', 'rgba(215,225,180,0.14)', 'rgba(14,16,8,0.32)', 'rgba(72,46,26,0.55)'));
  T.corrDark = makeCanvasTexture(256, 128, corrugated('#3c4042', 'rgba(200,212,218,0.13)', 'rgba(5,7,8,0.36)', 'rgba(78,52,34,0.5)'));

  T.pad = makeCanvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = '#9d9c92';
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, 6000, 0.11);
    g.strokeStyle = 'rgba(32,32,28,0.34)';
    g.lineWidth = 3;
    for (let i = 0; i <= 4; i++) {
      g.beginPath();
      g.moveTo((i * w) / 4, 0);
      g.lineTo((i * w) / 4, h);
      g.stroke();
      g.beginPath();
      g.moveTo(0, (i * h) / 4);
      g.lineTo(w, (i * h) / 4);
      g.stroke();
    }
    // oil stains and tire marks
    for (let i = 0; i < 9; i++) {
      g.fillStyle = `rgba(20,20,18,${0.06 + rnd() * 0.08})`;
      g.beginPath();
      g.ellipse(rnd() * w, rnd() * h, 16 + rnd() * 44, 10 + rnd() * 28, rnd() * 3, 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = 'rgba(22,22,20,0.18)';
    g.lineWidth = 14;
    g.beginPath();
    g.moveTo(w * 0.47, 0);
    g.bezierCurveTo(w * 0.44, h * 0.35, w * 0.53, h * 0.65, w * 0.5, h);
    g.stroke();
    g.beginPath();
    g.moveTo(w * 0.56, 0);
    g.bezierCurveTo(w * 0.54, h * 0.35, w * 0.62, h * 0.65, w * 0.58, h);
    g.stroke();
    // subtle yellow edge marking
    g.strokeStyle = 'rgba(224,176,72,0.5)';
    g.lineWidth = 5;
    g.setLineDash([28, 22]);
    g.strokeRect(14, 14, w - 28, h - 28);
    g.setLineDash([]);
  });

  T.helipad = makeCanvasTexture(512, 512, (g, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    g.fillStyle = '#464d4b';
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, 1800, 0.12);
    g.strokeStyle = '#d9d7cb';
    g.lineWidth = 12;
    g.beginPath();
    g.arc(cx, cy, 226, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = '#d3b25d';
    g.lineWidth = 8;
    g.setLineDash([36, 24]);
    g.beginPath();
    g.arc(cx, cy, 192, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#e8e4d7';
    g.font = 'bold 190px Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('H', cx, cy - 6);
    g.font = 'bold 22px Arial, sans-serif';
    g.fillText('LZ-1  //  FOUNDRY', cx, cy + 142);
    g.fillStyle = '#d3b25d';
    g.font = 'bold 15px monospace';
    g.fillText('TASK FORCE 7', cx, cy - 142);
  });

  const drawScreen = (armed) => (g, w, h) => {
    g.fillStyle = armed ? '#1c0905' : '#04150f';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = armed ? 'rgba(255,120,70,0.16)' : 'rgba(80,220,160,0.13)';
    g.lineWidth = 1;
    for (let x = 0; x < w; x += 16) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, h);
      g.stroke();
    }
    for (let y = 0; y < h; y += 16) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(w, y);
      g.stroke();
    }
    const col = armed ? '#ff8a5c' : '#59e3a5';
    g.fillStyle = col;
    g.font = 'bold 15px monospace';
    g.fillText('KESTREL RELAY NET', 12, 22);
    g.fillRect(12, 29, w - 24, 2);
    g.font = '12px monospace';
    g.fillText('NODE 04 // UPLINK', 12, 50);
    g.fillText(armed ? 'CHARGE: ARMED' : 'STATUS: STANDBY', 12, 68);
    if (armed) {
      g.fillStyle = '#ffd07a';
      g.font = 'bold 18px monospace';
      g.fillText('DETONATION', 12, 96);
      g.fillText('SEQUENCE', 12, 116);
    } else {
      g.fillStyle = 'rgba(89,227,165,0.75)';
      g.fillRect(12, 80, 92, 7);
      g.fillRect(12, 93, 140, 4);
      g.fillRect(12, 103, 112, 4);
    }
    g.fillStyle = armed ? 'rgba(255,138,92,0.5)' : 'rgba(89,227,165,0.45)';
    g.fillRect(12, h - 24, w - 24, 8);
    g.fillStyle = armed ? '#ffb347' : '#9ff5cc';
    g.fillRect(12, h - 24, armed ? w - 24 : 96, 8);
  };
  T.screenNormal = makeCanvasTexture(192, 128, drawScreen(false));
  T.screenArmed = makeCanvasTexture(192, 128, drawScreen(true));

  T.laptopScreen = makeCanvasTexture(256, 176, (g, w, h) => {
    g.fillStyle = '#051018';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#7fcbea';
    g.font = 'bold 18px monospace';
    g.fillText('BLACK MERIDIAN', 14, 26);
    g.fillStyle = '#ffb454';
    g.fillRect(14, 34, w - 28, 2);
    g.fillStyle = '#9ad6ee';
    g.font = '12px monospace';
    g.fillText('LOGISTICS // KARVINA CELL', 14, 56);
    g.fillText('> convoy 07  [IRONVEIL]', 14, 78);
    g.fillText('> relay site 04  [ACTIVE]', 14, 98);
    g.fillText('> foundry  [PRIORITY]', 14, 118);
    g.fillStyle = '#4e93ad';
    g.fillRect(14, 134, 170, 5);
    g.fillRect(14, 146, 120, 5);
    g.fillStyle = '#ffb454';
    g.font = '11px monospace';
    g.fillText('EXTRACTING...', 14, 166);
  });

  T.smoke = makeCanvasTexture(64, 64, (g, w, h) => {
    const grad = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
    grad.addColorStop(0, 'rgba(255,255,255,0.85)');
    grad.addColorStop(0.45, 'rgba(255,255,255,0.35)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  });

  return T;
}
