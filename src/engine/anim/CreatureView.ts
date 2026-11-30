import { Container, Graphics, MeshPlane, Text, type Texture } from 'pixi.js';
import type { CreatureInstance } from '../../types/world';
import { clamp, lerp, lerpAngle, normalizeAngle } from '../core/vec2';
import { depthScale } from '../sim/behaviors';
import {
  applySpineToPlaneVertices,
  computeSpinePoints,
  computeSquashScaleX,
  type SpinePoint,
} from './spineMath';

const MAX_TURN_BEND_RAD = (32 * Math.PI) / 180;

function lerpTint(z: number): number {
  // Atmospheric underwater tint: #6AA8D8 at z=0 -> #FFFFFF at z=1
  const t = clamp(0.45 + 0.55 * z, 0, 1);
  const r = Math.round(lerp(0x6a, 0xff, t));
  const g = Math.round(lerp(0xa8, 0xff, t));
  const b = Math.round(lerp(0xd8, 0xff, t));
  return (r << 16) | (g << 8) | b;
}

export class CreatureView {
  readonly id: string;
  readonly container: Container;
  private readonly bodyContainer: Container;
  private readonly mesh: MeshPlane;
  private readonly selectionRing: Graphics;
  private readonly speechContainer: Container | null = null;
  private readonly inkPuff: Graphics | null = null;
  private readonly speciesId: string;
  private readonly cols: number;
  private readonly rows: number;
  private readonly baseWidth: number;
  private readonly baseHeight: number;
  private readonly spineBuf: SpinePoint[] = [];
  private readonly isWalker: boolean;
  private lastLayerFar = false;
  private touchActionTimer = 0;
  private touchActionDuration = 1.0;

  constructor(creature: CreatureInstance, texture: Texture) {
    this.id = creature.record.id;
    this.speciesId = creature.species.id;
    this.container = new Container();
    this.bodyContainer = new Container();
    this.container.addChild(this.bodyContainer);

    const rig = creature.species.meshRig;
    this.isWalker = rig.deformMode === 'walk-bob';
    this.cols = Math.max(4, rig.cols);
    this.rows = Math.max(2, rig.rows);

    this.baseWidth = Math.max(24, creature.species.sizePx);
    this.baseHeight = Math.max(16, this.baseWidth / Math.max(0.3, creature.species.aspectRatio));

    this.mesh = new MeshPlane({
      texture,
      verticesX: this.cols,
      verticesY: this.rows,
    });
    // Center PlaneGeometry around (0, 0) instead of (0..width, 0..height)
    this.mesh.autoResize = false;
    this.bodyContainer.addChild(this.mesh);

    this.selectionRing = new Graphics();
    this.selectionRing.circle(0, 0, Math.max(this.baseWidth, this.baseHeight) * 0.62);
    this.selectionRing.stroke({ width: 3, color: 0xffffff, alpha: 0.9 });
    this.selectionRing.visible = false;
    this.bodyContainer.addChild(this.selectionRing);

    if (this.speciesId === 'octopus') {
      const ink = new Graphics();
      ink.circle(-24, 10, 26).fill({ color: 0x090412, alpha: 0.96 });
      ink.circle(-48, 18, 20).fill({ color: 0x120824, alpha: 0.94 });
      ink.circle(-10, 22, 18).fill({ color: 0x0d051a, alpha: 0.94 });
      ink.circle(-66, 26, 11).fill({ color: 0x180b2e, alpha: 0.88 });
      ink.circle(-36, 30, 12).fill({ color: 0x090412, alpha: 0.92 });
      ink.visible = false;
      this.inkPuff = ink;
      this.bodyContainer.addChildAt(ink, 0);
    }

    const speechText = creature.record.speechBubble?.trim();
    if (speechText) {
      const bubble = new Container();
      const label = new Text({
        text: speechText,
        style: {
          fontFamily: "system-ui, 'Noto Sans KR', sans-serif",
          fontSize: 15,
          fontWeight: '700',
          fill: 0x1e293b,
          align: 'center',
        },
      });
      label.anchor.set(0.5, 0.5);

      const padX = 14;
      const padY = 8;
      const bw = Math.max(54, label.width + padX * 2);
      const bh = Math.max(30, label.height + padY * 2);

      const bg = new Graphics();
      bg.roundRect(-bw * 0.5, -bh - 8, bw, bh, 14);
      bg.fill({ color: 0xffffff, alpha: 0.94 });
      bg.stroke({ width: 2.5, color: 0x2c2238, alpha: 0.9 });
      // Little speech tail pointer
      bg.moveTo(-6, -8);
      bg.lineTo(0, 0);
      bg.lineTo(6, -8);
      bg.closePath();
      bg.fill({ color: 0xffffff, alpha: 0.94 });
      bg.stroke({ width: 2, color: 0x2c2238, alpha: 0.9 });

      label.position.set(0, -bh * 0.5 - 8);
      bubble.addChild(bg, label);
      bubble.position.set(0, -(this.baseHeight * 0.55 + 14));
      this.speechContainer = bubble;
      this.container.addChild(bubble);
    }
  }

  get inFarLayer(): boolean {
    return this.lastLayerFar;
  }

  setInFarLayer(far: boolean): void {
    this.lastLayerFar = far;
  }

  /** Triggers a species-specific playful touch reaction! */
  triggerTouchAction(): void {
    this.touchActionDuration =
      this.speciesId === 'pufferfish'
        ? 3.2
        : this.speciesId === 'hermit-crab'
          ? 2.2
          : this.speciesId === 'octopus'
            ? 1.4
            : this.speciesId === 'sea-turtle' || this.speciesId === 'baby-dolphin' || this.speciesId === 'manta-ray'
              ? 1.25
              : 0.95;
    this.touchActionTimer = this.touchActionDuration;
  }

  update(c: CreatureInstance, alpha: number, timeSec: number, selected: boolean, dtSec = 1 / 60): void {
    const px = lerp(c.prevPos.x, c.pos.x, alpha);
    const py = lerp(c.prevPos.y, c.pos.y, alpha);
    const heading = lerpAngle(c.prevHeadingRad, c.headingRad, alpha);
    const dScale = depthScale(c.z) * (c.record.scale || 1);

    if (this.touchActionTimer > 0) {
      this.touchActionTimer = Math.max(0, this.touchActionTimer - dtSec);
    }
    const touchProgress =
      this.touchActionTimer > 0 ? 1 - this.touchActionTimer / this.touchActionDuration : 0;

    let actionScaleX = 1;
    let actionScaleY = 1;
    let actionOffsetY = 0;
    let actionRot = 0;

    // Pufferfish periodic inflation: strictly 45s normal size -> 15s puffed (60s wall-clock cycle, zero swim-speed coupling!)
    if (this.speciesId === 'pufferfish') {
      const cycle = timeSec % 60.0;
      let puffLevel = 0;
      if (cycle >= 45.0) {
        const puffedElapsed = cycle - 45.0; // 0..15s
        if (puffedElapsed < 0.6) {
          const u = puffedElapsed / 0.6;
          puffLevel = u * u * (3 - 2 * u);
        } else if (puffedElapsed < 14.2) {
          puffLevel = 1 + Math.sin((puffedElapsed - 0.6) * 3.0) * 0.025;
        } else {
          const u = Math.max(0, 1 - (puffedElapsed - 14.2) / 0.8);
          puffLevel = u * u * (3 - 2 * u);
        }
      }
      if (puffLevel > 0) {
        const puff = 1 + 0.62 * puffLevel;
        actionScaleX *= puff;
        actionScaleY *= puff;
      }
    }

    // Species-specific playful touch reactions
    if (this.touchActionTimer > 0) {
      const env = Math.sin(touchProgress * Math.PI);
      switch (this.speciesId) {
        case 'pufferfish': {
          // Touch puff: quick inflate -> hold big for ~2.2s -> smooth deflate
          const elapsed = this.touchActionDuration - this.touchActionTimer;
          let tLevel = 0;
          if (elapsed < 0.35) {
            const u = elapsed / 0.35;
            tLevel = u * u * (3 - 2 * u);
          } else if (elapsed < 2.55) {
            tLevel = 1 + Math.sin((elapsed - 0.35) * 5.2) * 0.04;
          } else {
            const u = Math.max(0, 1 - (elapsed - 2.55) / 0.65);
            tLevel = u * u * (3 - 2 * u);
          }
          const bigPuff = 1 + 0.74 * tLevel;
          actionScaleX = Math.max(actionScaleX, bigPuff);
          actionScaleY = Math.max(actionScaleY, bigPuff);
          break;
        }
        case 'octopus':
          actionOffsetY = -32 * env;
          actionRot = Math.sin(touchProgress * Math.PI * 3) * 0.25 * env;
          actionScaleX *= 1 + 0.14 * env;
          actionScaleY *= 1 - 0.1 * env;
          break;
        case 'crab':
          actionOffsetY = -30 * Math.abs(Math.sin(touchProgress * Math.PI * 2));
          actionRot = Math.sin(touchProgress * Math.PI * 6) * 0.24 * env;
          break;
        case 'jellyfish':
          actionOffsetY = -28 * env;
          actionScaleX *= 1 - 0.18 * Math.sin(touchProgress * Math.PI * 3);
          actionScaleY *= 1 + 0.24 * Math.sin(touchProgress * Math.PI * 3);
          break;
        case 'sea-turtle':
          actionRot = touchProgress * Math.PI * 2;
          actionScaleX *= 1 + 0.12 * env;
          actionScaleY *= 1 + 0.12 * env;
          break;
        case 'baby-dolphin':
          // Joyful upward arc jump + 360-degree flip!
          actionOffsetY = -58 * env;
          actionRot = touchProgress * Math.PI * 2;
          actionScaleX *= 1 + 0.14 * env;
          actionScaleY *= 1 + 0.14 * env;
          break;
        case 'manta-ray':
          // Graceful wide wing-flap glide & gentle banking sway
          actionOffsetY = -28 * env;
          actionScaleX *= 1 + 0.18 * Math.sin(touchProgress * Math.PI * 2);
          actionScaleY *= 1 - 0.14 * Math.sin(touchProgress * Math.PI * 2);
          actionRot = Math.sin(touchProgress * Math.PI * 2) * 0.28;
          break;
        case 'moorish-idol':
          // Snappy zigzag fin-flare dance
          actionOffsetY = -22 * Math.sin(touchProgress * Math.PI * 3);
          actionScaleX *= 1 + 0.18 * env;
          actionScaleY *= 1 + 0.22 * env;
          actionRot = Math.sin(touchProgress * Math.PI * 4) * 0.26 * env;
          break;
        case 'hermit-crab': {
          // Retreats tucked low into shell for ~1.6s then pops back out!
          const elapsed = this.touchActionDuration - this.touchActionTimer;
          const hide =
            elapsed < 0.25
              ? elapsed / 0.25
              : elapsed < 1.8
                ? 1
                : Math.max(0, 1 - (elapsed - 1.8) / 0.4);
          actionOffsetY = 12 * hide;
          actionScaleX *= 1 - 0.14 * hide;
          actionScaleY *= 1 - 0.26 * hide;
          break;
        }
        case 'seahorse':
          actionOffsetY = -22 * Math.abs(Math.sin(touchProgress * Math.PI * 2));
          actionRot = Math.sin(touchProgress * Math.PI * 4) * 0.32 * env;
          break;
        default:
          // Fish: excited pop & joyful wiggle!
          actionScaleX *= 1 + 0.22 * env;
          actionScaleY *= 1 + 0.16 * env;
          actionRot = Math.sin(touchProgress * Math.PI * 6) * 0.22 * env;
          break;
      }
    }

    if (this.inkPuff) {
      if (this.touchActionTimer > 0) {
        this.inkPuff.visible = true;
        this.inkPuff.scale.set(0.75 + touchProgress * 1.55);
        // Stay rich dark ink through the first 60% of the puff, then fade smoothly
        const fade = touchProgress < 0.6 ? 1 : Math.max(0, 1 - (touchProgress - 0.6) / 0.4);
        this.inkPuff.alpha = fade * 0.98;
      } else {
        this.inkPuff.visible = false;
      }
    }

    this.container.position.set(px, py + actionOffsetY);
    this.container.alpha = c.spawnAlpha;

    // Eat pulse + depth scale + puff/touch scale
    const eatPulse = c.eatAnimTimer > 0 ? 1 + 0.08 * Math.sin((c.eatAnimTimer / 0.3) * Math.PI) : 1;

    // Squash-turn X scale applied ONLY to bodyContainer so speechContainer never stretches or shears
    const squashX =
      c.flipProgress > 0
        ? computeSquashScaleX(c.flipProgress, c.facing, c.targetFacing)
        : c.facing;
    this.bodyContainer.scale.set(
      squashX * dScale * eatPulse * actionScaleX,
      dScale * eatPulse * actionScaleY,
    );

    // Rotation: when facing left (-1), subtract PI so the fish doesn't flip upside down
    if (this.isWalker) {
      this.bodyContainer.rotation = heading + actionRot;
    } else if (this.speciesId === 'seahorse' || this.speciesId === 'jellyfish') {
      // Keep seahorse & jellyfish gently upright instead of pitching strongly
      const visualFacing = squashX >= 0 ? 1 : -1;
      const localAngle = visualFacing === 1 ? heading : normalizeAngle(heading - Math.PI);
      this.bodyContainer.rotation = clamp(localAngle * 0.22, -0.14, 0.14) + actionRot;
    } else {
      const visualFacing = squashX >= 0 ? 1 : -1;
      const localAngle = visualFacing === 1 ? heading : normalizeAngle(heading - Math.PI);
      this.bodyContainer.rotation = clamp(localAngle, -0.55, 0.55) + actionRot;
    }

    // Atmospheric tint (darken slightly at mid-squash for 2.5D illusion)
    const squashDarken = c.flipProgress > 0 ? 1 - 0.15 * Math.sin(c.flipProgress * Math.PI) : 1;
    const baseTint = lerpTint(c.z);
    if (squashDarken < 0.99) {
      const r = Math.round(((baseTint >> 16) & 0xff) * squashDarken);
      const g = Math.round(((baseTint >> 8) & 0xff) * squashDarken);
      const b = Math.round((baseTint & 0xff) * squashDarken);
      this.mesh.tint = (r << 16) | (g << 8) | b;
    } else {
      this.mesh.tint = baseTint;
    }

    // Selection ring pulse
    this.selectionRing.visible = selected;
    if (selected) {
      const pulse = 1 + 0.07 * Math.sin(timeSec * 5);
      this.selectionRing.scale.set(pulse);
      this.selectionRing.alpha = 0.65 + 0.3 * Math.sin(timeSec * 5);
    }

    // Keep speech bubble completely steady, upright, and unscaled by squash-turn or body rotation
    if (this.speechContainer) {
      this.speechContainer.scale.set(dScale);
      this.speechContainer.position.set(0, -(this.baseHeight * 0.55 * actionScaleY + 14) * dScale);
      this.speechContainer.rotation = 0;
    }

    // Deform mesh vertices in-place
    const { buffer } = this.mesh.geometry.getAttribute('aPosition');
    const verts = buffer.data as Float32Array;
    if (this.isWalker) {
      this.deformWalker(verts, c);
    } else if (this.speciesId === 'jellyfish') {
      this.deformJellyfish(verts, timeSec, c);
    } else if (this.speciesId === 'seahorse') {
      this.deformSeahorse(verts, timeSec, c);
    } else if (c.species.meshRig.deformMode === 'rigid') {
      this.deformRigid(verts);
    } else {
      const rig = c.species.meshRig;
      const tailAmp = rig.tailAmp * (1 + c.tailKick * 0.5) * (c.state === 'idle' ? 0.45 : 1);
      // Turn C-bend: project angularVel into local frame (flip sign when facing left)
      const visualFacing = squashX >= 0 ? 1 : -1;
      const turnBend = clamp(-c.angularVel * 0.25 * visualFacing, -MAX_TURN_BEND_RAD, MAX_TURN_BEND_RAD);
      computeSpinePoints({
        length: this.baseWidth,
        cols: this.cols,
        phase: c.animPhase,
        tailAmp,
        uHinge: rig.uHinge,
        turnBendRad: turnBend,
        out: this.spineBuf,
      });
      applySpineToPlaneVertices(
        verts,
        this.cols,
        this.rows,
        this.baseWidth,
        this.baseHeight,
        this.spineBuf,
      );
    }
    buffer.update();
  }

  private deformJellyfish(verts: Float32Array, timeSec: number, c: CreatureInstance): void {
    // Keep top bell/head (v <= 0.56) completely steady; ONLY flutter the dangling tentacles below!
    for (let r = 0; r < this.rows; r++) {
      const vNorm = this.rows > 1 ? r / (this.rows - 1) : 0.5;
      const t = vNorm > 0.56 ? (vNorm - 0.56) / 0.44 : 0;
      const amp = 11.5 * t * t;
      for (let col = 0; col < this.cols; col++) {
        const uNorm = this.cols > 1 ? col / (this.cols - 1) : 0.5;
        const idx = (r * this.cols + col) * 2;
        const baseX = (uNorm - 0.5) * this.baseWidth;
        const baseY = (vNorm - 0.5) * this.baseHeight;
        const flutterX = t > 0 ? Math.sin(timeSec * 4.4 - t * 4.6 + uNorm * 3.8 + c.ageSec * 0.2) * amp : 0;
        verts[idx] = baseX + flutterX;
        verts[idx + 1] = baseY;
      }
    }
  }

  private deformSeahorse(verts: Float32Array, timeSec: number, c: CreatureInstance): void {
    // Very gentle upright seahorse motion: head & torso steady, only subtle curl at the bottom tail tip
    const bobY = Math.sin(timeSec * 2.2 + c.ageSec * 0.1) * 1.4;
    for (let r = 0; r < this.rows; r++) {
      const vNorm = this.rows > 1 ? r / (this.rows - 1) : 0.5;
      const tailT = vNorm > 0.65 ? (vNorm - 0.65) / 0.35 : 0;
      const swayX = tailT > 0 ? Math.sin(timeSec * 2.8 - tailT * 2.0) * 3.2 * tailT : 0;
      for (let col = 0; col < this.cols; col++) {
        const uNorm = this.cols > 1 ? col / (this.cols - 1) : 0.5;
        const idx = (r * this.cols + col) * 2;
        verts[idx] = (uNorm - 0.5) * this.baseWidth + swayX;
        verts[idx + 1] = (vNorm - 0.5) * this.baseHeight + bobY;
      }
    }
  }

  private deformRigid(verts: Float32Array): void {
    for (let r = 0; r < this.rows; r++) {
      const v = this.rows > 1 ? r / (this.rows - 1) - 0.5 : 0;
      for (let c = 0; c < this.cols; c++) {
        const u = this.cols > 1 ? c / (this.cols - 1) - 0.5 : 0;
        const idx = (r * this.cols + c) * 2;
        verts[idx] = u * this.baseWidth;
        verts[idx + 1] = v * this.baseHeight;
      }
    }
  }

  private deformWalker(verts: Float32Array, c: CreatureInstance): void {
    const speedRatio = clamp(Math.abs(c.vel.x) / Math.max(1, c.species.locomotion.cruiseSpeed), 0, 1.5);
    const bodyBob = Math.sin(c.animPhase * 2) * 2.2 * speedRatio;
    const legLift = 5.5 * speedRatio;

    for (let r = 0; r < this.rows; r++) {
      const vNorm = this.rows > 1 ? r / (this.rows - 1) : 0.5;
      const isBottom = vNorm > 0.65;
      const isTop = vNorm < 0.25;
      for (let col = 0; col < this.cols; col++) {
        const uNorm = this.cols > 1 ? col / (this.cols - 1) : 0.5;
        const idx = (r * this.cols + col) * 2;
        let x = (uNorm - 0.5) * this.baseWidth;
        let y = (vNorm - 0.5) * this.baseHeight + bodyBob;

        if (isBottom) {
          // Alternating left/right leg scuttle wave
          const sideSign = col % 2 === 0 ? 1 : -1;
          y -= Math.max(0, Math.sin(c.animPhase + sideSign * Math.PI * 0.5)) * legLift;
          x += Math.cos(c.animPhase + sideSign * Math.PI * 0.5) * 2.5 * speedRatio;
        } else if (isTop && (uNorm < 0.28 || uNorm > 0.72)) {
          // Subtle claw snip animation on top corners
          y += Math.sin(c.animPhase * 0.5 + (uNorm < 0.5 ? 0 : 1.2)) * 1.8;
        }
        verts[idx] = x;
        verts[idx + 1] = y;
      }
    }
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
