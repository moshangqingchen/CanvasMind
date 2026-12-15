import { neuralRandom } from "./neural-scene-geometry";
import type { NeuralLayout } from "./neural-motion";
import type { NeuralPalette, NeuralRgb } from "./neural-tokens";

const turn = Math.PI * 2;
type Paint = CanvasRenderingContext2D;
type Tone = (opacity: number) => string;
const tone = (color: NeuralRgb): Tone => {
  const channels = color.map(channel => Math.round(channel * 255)).join(",");
  return opacity => `rgba(${channels},${opacity})`;
};

function layer(width: number, height: number) {
  const surface = document.createElement("canvas");
  surface.width = width;
  surface.height = height;
  const ctx = surface.getContext("2d")!;
  ctx.translate(width / 2, height / 2);
  return ctx;
}

function bloom(ctx: Paint, x: number, y: number, radius: number, color: Tone, strength: number) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, color(strength));
  gradient.addColorStop(.16, color(strength * .55));
  gradient.addColorStop(.56, color(strength * .13));
  gradient.addColorStop(1, color(0));
  ctx.fillStyle = gradient;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

function flare(ctx: Paint, x: number, y: number, radius: number, color: Tone) {
  bloom(ctx, x, y, radius, color, .78);
  ctx.save();
  ctx.translate(x, y);
  for (const length of [3.8, 2.3]) {
    ctx.save();
    ctx.scale(length, .066);
    bloom(ctx, 0, 0, radius, color, .86);
    ctx.restore();
    ctx.rotate(Math.PI * .5);
  }
  ctx.restore();
}

/**
 * The fallback rasterizes the fine solar filaments once per palette. The
 * orbit is a separate plane: project its far half behind the sphere and
 * composite its near half in front, including the travelling sparks.
 */
export class CanvasEclipse {
  private sphere = layer(824, 824);
  private equator = layer(960, 252);
  private field = layer(520, 520);
  private dial = layer(560, 560);
  private readonly sun: Tone;
  private readonly rose: Tone;
  private readonly amber: Tone;
  private readonly violet: Tone;
  private readonly gold: Tone;
  private readonly cool: Tone;

  constructor(readonly palette: NeuralPalette, private light: boolean) {
    this.sun = tone(light ? palette.emberLight : [1, .974, .86]);
    this.rose = tone(light ? palette.ember : [1, .55, .39]);
    this.amber = tone(palette.ember);
    this.violet = tone(light ? [.38, .47, .61] : [.53, .61, 1]);
    this.gold = tone(palette.emberLight);
    this.cool = tone(palette.canvases);
    this.buildSphere();
    this.buildRing();
    this.buildDust();
    this.buildDial();
  }

  private buildSphere() {
    const ctx = this.sphere, random = neuralRandom(8123);
    const radius = 202;
    const { sun, rose, amber, violet } = this;
    const halo = ctx.createRadialGradient(0, 0, radius, 0, 0, 410);
    halo.addColorStop(0, sun(.96));
    halo.addColorStop(.018, amber(.94));
    halo.addColorStop(.07, rose(.46));
    halo.addColorStop(.23, amber(.13));
    halo.addColorStop(.52, rose(.052));
    halo.addColorStop(1, rose(0));
    ctx.fillStyle = halo;
    ctx.fillRect(-412, -412, 824, 824);
    bloom(ctx, 144, 155, 240, violet, .54);
    bloom(ctx, -82, -177, 212, rose, .58);
    bloom(ctx, -98, -167, 154, amber, .73);

    // Correlated lengths make bands of plasma, not a uniform spoked wheel.
    const filament = [rose(.15), amber(.11), sun(.13), violet(.09)];
    for (let i = 0; i < 1350; i++) {
      const a = random() * turn;
      const swell = .52 + .28 * Math.sin(7 * a) + .13 * Math.cos(19 * a) + .07 * Math.sin(41 * a);
      const length = (12 + 145 * swell) * random() ** 3;
      const ca = Math.cos(a), sa = Math.sin(a), bend = length * (.18 * Math.sin(13 * a) + .1);
      ctx.strokeStyle = filament[i % 4];
      ctx.lineWidth = .35 + random() * .85;
      ctx.beginPath();
      ctx.moveTo(radius * ca, radius * sa);
      ctx.quadraticCurveTo((radius + length * .5) * ca, (radius + length * .5) * sa,
        (radius + length) * ca - bend * sa, (radius + length) * sa + bend * ca);
      ctx.stroke();
    }
    // A thin, uneven photosphere surrounds the occulting disc.
    for (let band = 0; band < 56; band++) {
      const phase = random() * turn;
      ctx.beginPath();
      for (let i = 0; i <= 220; i++) {
        const a = turn * i / 220;
        const r = radius + 1 + (1 + Math.sin(5 * a + phase)) * (1 + Math.sin(11 * a + phase)) * (2 + 2 * Math.sin(3 * a)) + random() * 2;
        ctx.lineTo(r * Math.cos(a), r * Math.sin(a));
      }
      ctx.lineWidth = .65;
      ctx.strokeStyle = band % 2 ? sun(.12) : amber(.13);
      ctx.stroke();
    }
    const shadow = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
    if (this.light) {
      shadow.addColorStop(0, this.gold(1));
      shadow.addColorStop(.22, tone(this.palette.shell)(1));
      shadow.addColorStop(.55, tone(this.palette.center)(1));
      shadow.addColorStop(.9, tone(this.palette.background)(1));
      shadow.addColorStop(1, this.gold(.96));
    } else {
      shadow.addColorStop(0, amber(1));
      shadow.addColorStop(.14, "rgb(122,68,28)");
      shadow.addColorStop(.36, "rgb(51,34,24)");
      shadow.addColorStop(.65, "rgb(23,21,23)");
      shadow.addColorStop(.88, "rgb(14,13,17)");
      shadow.addColorStop(.96, "rgb(50,37,30)");
      shadow.addColorStop(.991, "rgb(164,116,61)");
      shadow.addColorStop(1, amber(.99));
    }
    ctx.fillStyle = shadow;
    ctx.beginPath(); ctx.arc(0, 0, radius, 0, turn); ctx.fill();
    ctx.strokeStyle = sun(.96); ctx.lineWidth = 1.6; ctx.stroke();
    ctx.save();
    ctx.clip();
    bloom(ctx, 98, 190, 242, violet, .47);
    bloom(ctx, -77, -205, 242, amber, .53);
    // Subtle contour arcs catch the grazing light just inside the limb.
    for (let i = 0; i < 96; i++) {
      const a = random() * turn;
      ctx.strokeStyle = i % 3 ? amber(.11) : violet(.14);
      ctx.lineWidth = .5;
      ctx.beginPath(); ctx.arc(0, 0, 200 - random() ** 2 * 48, a, a + .08 + random() * .72); ctx.stroke();
    }
    ctx.restore();
    // Counter-light on the opposite rim, fading through the two tangents.
    const blue = ctx.createLinearGradient(-98, -98, 99, 99);
    const edge = this.light ? violet : tone([.73, .83, 1]);
    blue.addColorStop(0, edge(0));
    blue.addColorStop(.46, edge(.1));
    blue.addColorStop(.74, edge(.96));
    blue.addColorStop(1, edge(1));
    ctx.strokeStyle = blue;
    ctx.beginPath(); ctx.arc(0, 0, radius, 0, turn);
    for (const width of [46, 32, 23, 16, 10, 7, 5, 3]) {
      ctx.lineWidth = width; ctx.globalAlpha = Math.min(.85, 3.7 / width); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    if (!this.light) {
      ctx.globalCompositeOperation = "lighter";
      ctx.lineWidth = 1.7;
      ctx.strokeStyle = sun(.95); ctx.stroke();
    }
    flare(ctx, -114, -167, 58, sun);
    flare(ctx, 135, 150, 51, edge);
    flare(ctx, -180, 92, 13, sun);
    ctx.globalCompositeOperation = "source-over";
  }

  private buildRing() {
    const ctx = this.equator, random = neuralRandom(3294);
    const gradient = ctx.createLinearGradient(-440, 0, 440, 0);
    gradient.addColorStop(0, this.cool(.45));
    gradient.addColorStop(.26, this.violet(.68));
    gradient.addColorStop(.55, this.sun(.8));
    gradient.addColorStop(.85, this.amber(.92));
    gradient.addColorStop(1, this.gold(.49));
    ctx.strokeStyle = gradient;
    for (const [radius, width, opacity] of [[.85, .8, .28], [.94, 2, .18], [.98, 7, .08], [1, 1.4, 1], [1.015, .74, .52], [1.1, .86, .52]]) {
      ctx.lineWidth = width;
      ctx.globalAlpha = opacity;
      ctx.beginPath(); ctx.ellipse(0, 0, 414 * radius, 85 * radius, 0, 0, turn); ctx.stroke();
    }
    const colors = [this.sun(.88), this.amber(.92), this.violet(.9), this.gold(.9)];
    for (let i = 0; i < 2600; i++) {
      const a = random() * turn, r = 1 + (random() - .5) * random() * .29;
      const size = .7 + random() ** 4 * 1.9;
      ctx.globalAlpha = random() * .8;
      ctx.fillStyle = colors[i % 4];
      ctx.fillRect(414 * r * Math.cos(a), 85 * r * Math.sin(a) + (random() - .5) * 10, size, size);
    }
    ctx.globalAlpha = 1;
  }

  private buildDial() {
    const ctx = this.dial;
    for (const radius of [.978, 1.024]) {
      ctx.lineWidth = 1;
      ctx.strokeStyle = this.gold(this.light ? .55 : .37);
      ctx.beginPath(); ctx.arc(0, 0, radius * 256, 0, turn); ctx.stroke();
    }
    for (let i = 0; i < 120; i++) {
      const strong = i % 5 === 0;
      ctx.strokeStyle = (i > 10 && i < 55 ? this.cool : this.gold)(strong ? .93 : .61);
      ctx.lineWidth = strong ? 1.6 : 1;
      ctx.beginPath();
      ctx.moveTo(strong ? 248 : 252, 0);
      ctx.lineTo(i % 15 === 0 ? 270 : strong ? 261 : 257, 0);
      ctx.stroke();
      if (i % 15 === 0) flare(ctx, 264, 0, 8, i > 10 && i < 55 ? this.cool : this.gold);
      ctx.rotate(turn / 120);
    }
  }

  private buildDust() {
    const ctx = this.field, random = neuralRandom(5415);
    const colors = [this.amber(.91), this.sun(.93), this.rose(.86), this.violet(.78)];
    for (let i = 0; i < 2700; i++) {
      const radius = 8 + random() ** 1.3 * 245;
      const a = (i % 5) * turn / 5 + radius * .042 + (random() - .5) * (1.4 + random() * 2);
      const size = .48 + random() ** 5 * 1.6;
      ctx.fillStyle = colors[i % 4];
      ctx.globalAlpha = (.18 + random() * .82) * (1 - radius / 265);
      ctx.fillRect(radius * Math.cos(a), radius * Math.sin(a), size, size);
    }
    ctx.globalAlpha = 1;
    for (let i = 0; i < 52; i++) {
      const angle = random() * turn, r = 40 + random() * 173;
      const x = r * Math.cos(angle), y = r * Math.sin(angle);
      bloom(ctx, x, y, 6, this.amber, .6);
      ctx.fillStyle = this.sun(.9);
      ctx.beginPath(); ctx.arc(x, y, .67 + random() ** 2 * 1.85, 0, turn); ctx.fill();
    }
  }

  draw(ctx: Paint, core: NeuralLayout["core"], time: number, intensity: number, quality: number) {
    const r = core.radius;
    if (r <= 0) return;
    const small = r < 88, opacity = ctx.globalAlpha;
    ctx.save();
    ctx.translate(core.x, core.y);
    const ring = (front: boolean, secondary: boolean) => {
      const tilt = secondary ? .63 : -.32;
      const axis = r * (secondary ? 1.17 : 1.37);
      const flatten = Math.cos(secondary ? 1.18 : 1.265);
      ctx.save();
      ctx.rotate(tilt);
      ctx.globalAlpha = opacity * (secondary ? .47 : .92) * (front ? 1 : .79);
      const halfWidth = axis * 480 / 414, halfHeight = axis * flatten * 126 / 85;
      ctx.drawImage(this.equator.canvas, 0, front ? 126 : 0, 960, 126, -halfWidth, front ? 0 : -halfHeight, halfWidth * 2, halfHeight);
      const sparks = small || quality > 0 ? 2 : 4;
      ctx.globalAlpha = opacity;
      for (let i = 0; i < sparks; i++) {
        const a = time * (secondary ? -.165 : .235) + i * 2.4 + (secondary ? 4.4 : .26);
        if ((Math.sin(a) >= 0) !== front) continue;
        const x = axis * Math.cos(a), y = axis * flatten * Math.sin(a);
        const color = secondary ? this.cool : this.gold;
        bloom(ctx, x, y, Math.max(4, r * .054), color, .84);
        ctx.fillStyle = this.sun(.98);
        ctx.beginPath(); ctx.arc(x, y, Math.max(.75, r * .008), 0, turn); ctx.fill();
      }
      ctx.restore();
    };
    ring(false, true);
    ring(false, false);
    const extent = r * .795 * 412 / 202;
    ctx.drawImage(this.sphere.canvas, -extent, -extent, extent * 2, extent * 2);
    ctx.save();
    ctx.rotate(time * .075);
    const dial = r * 280 / 256;
    ctx.drawImage(this.dial.canvas, -dial, -dial, 2 * dial, 2 * dial);
    ctx.restore();
    ctx.save();
    ctx.rotate(time * .058);
    ctx.drawImage(this.field.canvas, -r * .76, -r * .76, r * 1.52, r * 1.52);
    ctx.restore();
    ctx.save();
    ctx.lineWidth = Math.max(.5, r * .003);
    for (const [radius, tilt, minor] of [[.28, -.4, .98], [.31, time * .28, .76], [.635, -.98, .76], [.5, .21, .41]]) {
      ctx.strokeStyle = this.gold(radius > .4 ? .34 : .56);
      ctx.beginPath(); ctx.ellipse(0, 0, r * radius, r * radius * minor, tilt, 0, turn); ctx.stroke();
    }
    const flareSize = r * (.26 + intensity * .08 + .012 * Math.sin(time * 1.17));
    if (!this.light) ctx.globalCompositeOperation = "lighter";
    bloom(ctx, 0, 0, flareSize * 1.87, this.amber, .8);
    flare(ctx, 0, 0, flareSize, this.sun);
    bloom(ctx, 0, 0, flareSize * .67, this.sun, 1);
    if (this.light) {
      const reach = flareSize * 4;
      ctx.beginPath();
      ctx.moveTo(-reach, reach);
      ctx.lineTo(reach, -reach);
      ctx.lineTo(reach, reach);
      ctx.clip();
      flare(ctx, 0, 0, flareSize, this.violet);
      bloom(ctx, flareSize * .25, flareSize * .25, flareSize * 1.45, this.violet, .72);
    }
    ctx.restore();
    ring(true, true);
    ring(true, false);
    ctx.restore();
  }

  dispose() {
    for (const { canvas } of [this.sphere, this.equator, this.field, this.dial]) {
      canvas.width = 0; canvas.height = 0;
    }
  }
}
