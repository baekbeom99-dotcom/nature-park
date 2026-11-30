import { useEffect, useRef, useState } from 'react';
import { gameSfx } from '../audio/gameSfx';
import type { ActiveGameType } from '../state/uiStore';
import './miniGame.css';

const GAME_DURATION_SEC = 45;

interface BubbleTarget {
  id: number;
  kind: 'normal' | 'gold' | 'rainbow';
  xPct: number;
  yPct: number;
  sizePx: number;
  speedPctPerSec: number;
  swayPhase: number;
  swayAmp: number;
  points: number;
}

interface SharkTarget {
  id: number;
  xPct: number;
  yPct: number;
  facing: 1 | -1;
  speedPctPerSec: number;
  hp: number;
  maxHp: number;
  hitFlash: number;
  repelled: boolean;
}

interface FloatingFx {
  id: number;
  xPct: number;
  yPct: number;
  text: string;
}

export interface OceanMiniGameProps {
  gameType: ActiveGameType;
  onExit: () => void;
}

export function OceanMiniGame({ gameType, onExit }: OceanMiniGameProps) {
  const [timeLeft, setTimeLeft] = useState(GAME_DURATION_SEC);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [repelledCount, setRepelledCount] = useState(0);
  const [poppedCount, setPoppedCount] = useState(0);
  const [finished, setFinished] = useState(false);

  const [bubbles, setBubbles] = useState<BubbleTarget[]>([]);
  const [sharks, setSharks] = useState<SharkTarget[]>([]);
  const [fxList, setFxList] = useState<FloatingFx[]>([]);

  const nextIdRef = useRef(1);
  const scoreRef = useRef(0);
  const comboRef = useRef(0);
  const sharkWaveRef = useRef(0);
  const finishedRef = useRef(false);

  const sharkImgUrl = `${import.meta.env.BASE_URL ?? '/'}assets/sprites/shark.png`;

  const spawnFx = (xPct: number, yPct: number, text: string) => {
    const id = nextIdRef.current++;
    setFxList((prev) => [...prev.slice(-14), { id, xPct, yPct, text }]);
    setTimeout(() => {
      setFxList((prev) => prev.filter((f) => f.id !== id));
    }, 680);
  };

  const resetGame = () => {
    setTimeLeft(GAME_DURATION_SEC);
    setScore(0);
    setCombo(0);
    setMaxCombo(0);
    setRepelledCount(0);
    setPoppedCount(0);
    setFinished(false);
    setBubbles([]);
    setSharks([]);
    setFxList([]);
    scoreRef.current = 0;
    comboRef.current = 0;
    sharkWaveRef.current = 0;
    finishedRef.current = false;
  };

  useEffect(() => {
    resetGame();
  }, [gameType]);

  // Countdown timer
  useEffect(() => {
    if (finished) return;
    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          finishedRef.current = true;
          setFinished(true);
          gameSfx.playGameOver();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [finished, gameType]);

  // Main animation & spawn loop
  useEffect(() => {
    if (finished) return;
    let raf = 0;
    let lastTs = performance.now();
    let spawnAcc = 0;

    // Immediately spawn first wave so the screen feels alive right away
    if (gameType === 'bubble-pop') {
      const initial: BubbleTarget[] = Array.from({ length: 4 }, (_, i) => ({
        id: nextIdRef.current++,
        kind: i === 0 ? 'gold' : 'normal',
        xPct: 16 + i * 22 + (Math.random() * 8 - 4),
        yPct: 86 + i * 5,
        sizePx: i === 0 ? 74 : 68,
        speedPctPerSec: 16 + Math.random() * 6,
        swayPhase: Math.random() * Math.PI * 2,
        swayAmp: 2.2,
        points: i === 0 ? 30 : 10,
      }));
      setBubbles(initial);
    } else if (gameType === 'shark-defense') {
      const fromLeft = Math.random() > 0.5;
      setSharks([
        {
          id: nextIdRef.current++,
          xPct: fromLeft ? -8 : 108,
          yPct: 32 + Math.random() * 34,
          facing: fromLeft ? 1 : -1,
          speedPctPerSec: 11.5,
          hp: 5,
          maxHp: 5,
          hitFlash: 0,
          repelled: false,
        },
      ]);
    }

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      spawnAcc += dt;

      if (gameType === 'bubble-pop') {
        if (spawnAcc >= 0.72) {
          spawnAcc = 0;
          const r = Math.random();
          const kind: BubbleTarget['kind'] = r < 0.14 ? 'rainbow' : r < 0.4 ? 'gold' : 'normal';
          const b: BubbleTarget = {
            id: nextIdRef.current++,
            kind,
            xPct: 10 + Math.random() * 80,
            yPct: 106,
            sizePx: kind === 'rainbow' ? 84 : kind === 'gold' ? 74 : 66 + Math.random() * 14,
            speedPctPerSec: kind === 'rainbow' ? 23 : kind === 'gold' ? 19 : 14 + Math.random() * 7,
            swayPhase: Math.random() * Math.PI * 2,
            swayAmp: 2.5 + Math.random() * 2,
            points: kind === 'rainbow' ? 50 : kind === 'gold' ? 30 : 10,
          };
          setBubbles((prev) => (prev.length < 14 ? [...prev, b] : prev));
        }

        setBubbles((prev) =>
          prev
            .map((b) => ({
              ...b,
              yPct: b.yPct - b.speedPctPerSec * dt,
              swayPhase: b.swayPhase + dt * 2.4,
            }))
            .filter((b) => b.yPct > -10),
        );
      } else if (gameType === 'shark-defense') {
        if (spawnAcc >= 3.2) {
          spawnAcc = 0;
          sharkWaveRef.current += 1;
          const fromLeft = Math.random() > 0.5;
          const maxHp = Math.min(9, 5 + Math.floor(sharkWaveRef.current / 3));
          const speed = Math.min(18, 11 + sharkWaveRef.current * 0.65);
          const s: SharkTarget = {
            id: nextIdRef.current++,
            xPct: fromLeft ? -10 : 110,
            yPct: 24 + Math.random() * 48,
            facing: fromLeft ? 1 : -1,
            speedPctPerSec: speed,
            hp: maxHp,
            maxHp,
            hitFlash: 0,
            repelled: false,
          };
          setSharks((prev) => (prev.filter((sh) => !sh.repelled).length < 3 ? [...prev, s] : prev));
        }

        setSharks((prev) => {
          const next: SharkTarget[] = [];
          for (const s of prev) {
            const moveDir = s.repelled ? -s.facing : s.facing;
            const speed = s.repelled ? 48 : s.speedPctPerSec;
            const nx = s.xPct + moveDir * speed * dt;
            const ny = s.repelled ? s.yPct - 18 * dt : s.yPct + Math.sin(now * 0.004 + s.id) * 4 * dt;
            const outOfBounds = nx < -18 || nx > 118 || ny < -18;
            if (outOfBounds) {
              if (!s.repelled) {
                comboRef.current = 0;
                setCombo(0);
              }
              continue;
            }
            next.push({
              ...s,
              xPct: nx,
              yPct: ny,
              hitFlash: Math.max(0, s.hitFlash - dt),
            });
          }
          return next;
        });
      }

      if (!finishedRef.current) {
        raf = requestAnimationFrame(tick);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [gameType, finished]);

  const handlePopBubble = (b: BubbleTarget) => {
    if (finished) return;
    setBubbles((prev) => prev.filter((item) => item.id !== b.id));
    const nextCombo = comboRef.current + 1;
    comboRef.current = nextCombo;
    setCombo(nextCombo);
    setMaxCombo((m) => Math.max(m, nextCombo));
    setPoppedCount((c) => c + 1);

    const multiplier = nextCombo >= 10 ? 2 : nextCombo >= 5 ? 1.5 : 1;
    const gained = Math.round(b.points * multiplier);
    scoreRef.current += gained;
    setScore(scoreRef.current);

    gameSfx.playBubblePop(nextCombo, b.kind !== 'normal');
    spawnFx(
      b.xPct,
      b.yPct,
      b.kind === 'rainbow' ? `🌈 +${gained}!` : b.kind === 'gold' ? `✨ +${gained}` : `+${gained}`,
    );
  };

  const handleTapShark = (s: SharkTarget) => {
    if (finished || s.repelled) return;
    const nextHp = s.hp - 1;
    if (nextHp <= 0) {
      const nextCombo = comboRef.current + 1;
      comboRef.current = nextCombo;
      setCombo(nextCombo);
      setMaxCombo((m) => Math.max(m, nextCombo));
      setRepelledCount((c) => c + 1);

      const gained = 100 + (nextCombo - 1) * 25;
      scoreRef.current += gained;
      setScore(scoreRef.current);

      gameSfx.playSharkRepel();
      spawnFx(s.xPct, s.yPct - 6, `🫧 쫓아냈다! +${gained}`);
      setSharks((prev) =>
        prev.map((item) => (item.id === s.id ? { ...item, hp: 0, repelled: true, hitFlash: 0.25 } : item)),
      );
    } else {
      scoreRef.current += 10;
      setScore(scoreRef.current);
      gameSfx.playSharkHit();
      spawnFx(s.xPct + (Math.random() * 8 - 4), s.yPct - 4, '🫧 퍽! +10');
      setSharks((prev) =>
        prev.map((item) =>
          item.id === s.id
            ? { ...item, hp: nextHp, hitFlash: 0.14, xPct: item.xPct - item.facing * 2.2 }
            : item,
        ),
      );
    }
  };

  const stars = score >= 600 ? '⭐⭐⭐' : score >= 300 ? '⭐⭐' : '⭐';
  const title = gameType === 'shark-defense' ? '🦈 상어 쫓아내기' : '🫧 진주 방울 터뜨리기';

  return (
    <div className="np-game-overlay" data-testid="ocean-mini-game" aria-label={title}>
      <div className="np-game-topbar">
        <span className="np-game-title">{title}</span>
        <span className={`np-game-stat${timeLeft <= 10 ? ' np-game-stat--urgent' : ''}`}>
          ⏱️ {timeLeft}초
        </span>
        <span className="np-game-stat">🏆 {score}점</span>
        {combo >= 2 && <span className="np-game-stat np-game-stat--combo">🔥 {combo} 콤보</span>}
        <button type="button" className="np-game-exit" onClick={onExit}>
          ✕ 나가기
        </button>
      </div>

      {gameType === 'bubble-pop' &&
        bubbles.map((b) => (
          <button
            key={b.id}
            type="button"
            className={`np-game-bubble np-game-bubble--${b.kind}`}
            style={{
              left: `${b.xPct + Math.sin(b.swayPhase) * b.swayAmp}%`,
              top: `${b.yPct}%`,
              width: `${b.sizePx}px`,
              height: `${b.sizePx}px`,
            }}
            aria-label="물방울 터뜨리기"
            onPointerDown={(e) => {
              e.stopPropagation();
              handlePopBubble(b);
            }}
          >
            <span className="np-game-bubble-icon">
              {b.kind === 'rainbow' ? '🌈' : b.kind === 'gold' ? '✨' : '🫧'}
            </span>
          </button>
        ))}

      {gameType === 'shark-defense' &&
        sharks.map((s) => (
          <div
            key={s.id}
            role="button"
            tabIndex={0}
            aria-label="상어 쫓아내기"
            className={`np-game-shark${s.hitFlash > 0 ? ' np-game-shark--hit' : ''}${s.repelled ? ' np-game-shark--repelled' : ''}`}
            style={{
              left: `${s.xPct}%`,
              top: `${s.yPct}%`,
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
              handleTapShark(s);
            }}
          >
            {!s.repelled && (
              <div className="np-game-shark-hp">
                <div
                  className="np-game-shark-hp-fill"
                  style={{ width: `${(s.hp / s.maxHp) * 100}%` }}
                />
              </div>
            )}
            <img
              src={sharkImgUrl}
              alt="상어"
              className="np-game-shark-img"
              style={{
                transform: `scaleX(${s.repelled ? -s.facing : s.facing}) ${s.repelled ? 'rotate(-18deg)' : ''}`,
              }}
            />
            {s.repelled && <span className="np-game-shark-dizzy">😵‍💫</span>}
          </div>
        ))}

      {fxList.map((fx) => (
        <div
          key={fx.id}
          className="np-game-fx"
          style={{ left: `${fx.xPct}%`, top: `${fx.yPct}%` }}
        >
          {fx.text}
        </div>
      ))}

      {finished && (
        <div className="np-game-result-backdrop" role="dialog" aria-label="게임 결과">
          <div className="np-game-result-card">
            <div className="np-game-result-stars">{stars}</div>
            <h2>{title} 완료!</h2>
            <div className="np-game-result-score">{score}점</div>
            <div className="np-game-result-meta">
              {gameType === 'shark-defense'
                ? `쫓아낸 상어 ${repelledCount}마리 · 최고 ${maxCombo}콤보`
                : `터뜨린 방울 ${poppedCount}개 · 최고 ${maxCombo}콤보`}
            </div>
            <div className="np-game-result-actions">
              <button type="button" className="np-game-btn-retry" onClick={resetGame}>
                🔄 다시 하기
              </button>
              <button type="button" className="np-game-btn-close" onClick={onExit}>
                🌊 바다로 돌아가기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
