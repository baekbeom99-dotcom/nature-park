import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  COLORING_TEMPLATES,
  hasAssetTemplate,
  type ColoringTemplateMeta,
} from '../gallery/templates';
import {
  A4_SCAN_RECT,
  A4_SHEET_HEIGHT,
  A4_SHEET_WIDTH,
  buildPrintableSheetCanvas,
  buildPrintableSheetCanvasAsync,
  downloadTemplateSheetPng,
  printTemplateSheet,
} from '../gallery/print/printSheet';
import { processScannedCanvas, type ScanResult } from '../gallery/scan/scanProcessor';
import type { BiomeId, Vec2 } from '../types/world';
import type { SubmittedDrawing } from './ColoringStudio';
import './paperScan.css';

export interface PaperScanPanelProps {
  mode: 'print' | 'scan';
  biomeId?: BiomeId;
  onBack: () => void;
  onSubmit: (drawing: SubmittedDrawing & { source: 'scan' }) => Promise<void> | void;
}

const BIOME_SEND_LABEL: Record<BiomeId, string> = {
  ocean: '🌊 바다로 보내기',
  grassland: '🌿 초원으로 보내기',
  desert: '🏜️ 사막으로 보내기',
};

const CORNER_LABELS = ['좌상(TL)', '우상(TR)', '우하(BR)', '좌하(BL)'] as const;

function defaultQuadForSize(w: number, h: number): [Vec2, Vec2, Vec2, Vec2] {
  const sx = w / A4_SHEET_WIDTH;
  const sy = h / A4_SHEET_HEIGHT;
  const x0 = Math.round(A4_SCAN_RECT.x * sx);
  const y0 = Math.round(A4_SCAN_RECT.y * sy);
  const x1 = Math.round((A4_SCAN_RECT.x + A4_SCAN_RECT.size) * sx);
  const y1 = Math.round((A4_SCAN_RECT.y + A4_SCAN_RECT.size) * sy);
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}

export function PaperScanPanel({ mode, biomeId, onBack, onSubmit }: PaperScanPanelProps) {
  const availableTemplates = useMemo(() => {
    if (!biomeId) return COLORING_TEMPLATES;
    const filtered = COLORING_TEMPLATES.filter((t) => t.biomeId === biomeId);
    return filtered.length > 0 ? filtered : COLORING_TEMPLATES;
  }, [biomeId]);

  const initialTpl = availableTemplates[0];
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(initialTpl.id);
  const [studentName, setStudentName] = useState<string>('');
  const [nickname, setNickname] = useState<string>(initialTpl.defaultNickname || initialTpl.nameKo);
  const [speechBubble, setSpeechBubble] = useState<string>('');
  const [brightness, setBrightness] = useState<number>(1.0);
  const [saturation, setSaturation] = useState<number>(1.1);
  const [quad, setQuad] = useState<[Vec2, Vec2, Vec2, Vec2]>(() =>
    defaultQuadForSize(A4_SHEET_WIDTH, A4_SHEET_HEIGHT),
  );
  const [hasSource, setHasSource] = useState<boolean>(false);
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [processing, setProcessing] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [draggingCorner, setDraggingCorner] = useState<number | null>(null);

  useEffect(() => {
    if (!availableTemplates.some((t) => t.id === selectedTemplateId)) {
      const next = availableTemplates[0];
      setSelectedTemplateId(next.id);
      setNickname(next.defaultNickname || next.nameKo);
    }
  }, [availableTemplates, selectedTemplateId]);

  const printPreviewRef = useRef<HTMLCanvasElement | null>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const resultCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const quadBoxRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const currentTemplate: ColoringTemplateMeta =
    availableTemplates.find((t) => t.id === selectedTemplateId) ?? availableTemplates[0];
  const sendLabel = BIOME_SEND_LABEL[biomeId ?? 'ocean'];

  const handleSelectTemplate = (tpl: ColoringTemplateMeta) => {
    setSelectedTemplateId(tpl.id);
    setNickname(tpl.defaultNickname || tpl.nameKo);
  };

  // 인쇄 모드: A4 마커 시트 실시간 미리보기 (고화질 도안 직접 로드 — 벡터 깜빡임 방지)
  useEffect(() => {
    if (mode !== 'print') return;
    let cancelled = false;
    const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
    const drawSheet = (sheet: HTMLCanvasElement) => {
      const target = printPreviewRef.current;
      if (!target || cancelled) return;
      target.width = sheet.width;
      target.height = sheet.height;
      const ctx = target.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, target.width, target.height);
        ctx.drawImage(sheet, 0, 0);
      }
    };
    if (!hasAssetTemplate(selectedTemplateId) || isJsdom) {
      drawSheet(buildPrintableSheetCanvas(selectedTemplateId));
      return () => {
        cancelled = true;
      };
    }
    void buildPrintableSheetCanvasAsync(selectedTemplateId).then(drawSheet);
    return () => {
      cancelled = true;
    };
  }, [mode, selectedTemplateId]);

  // 카메라 스트림 정리
  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  // 변환 결과 캔버스 동기화
  const syncResultPreview = useCallback((res: ScanResult | null) => {
    const out = resultCanvasRef.current;
    if (!out || !res || !res.textureCanvas) return;
    out.width = res.textureCanvas.width;
    out.height = res.textureCanvas.height;
    const ctx = out.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, out.width, out.height);
      ctx.drawImage(res.textureCanvas, 0, 0);
    }
  }, []);

  const runScan = useCallback(
    async (useManualQuad: boolean, overrideQuad?: [Vec2, Vec2, Vec2, Vec2]) => {
      const src = sourceCanvasRef.current;
      if (!src) return;
      setProcessing(true);
      try {
        const res = await processScannedCanvas(src, {
          templateId: selectedTemplateId,
          manualQuad: useManualQuad ? (overrideQuad ?? quad) : undefined,
          brightness,
          saturation,
        });
        setScanResult(res);
        if (res.detectedQuad) {
          setQuad(res.detectedQuad);
        }
        syncResultPreview(res);
      } finally {
        setProcessing(false);
      }
    },
    [selectedTemplateId, quad, brightness, saturation, syncResultPreview],
  );

  // 스캔 모드 초기 데모 시트 로드 (즉시 변환 체험 및 테스트 지원)
  useEffect(() => {
    if (mode !== 'scan') return;
    const src = sourceCanvasRef.current;
    if (!src || hasSource) return;
    const demoSheet = buildPrintableSheetCanvas(selectedTemplateId);
    src.width = demoSheet.width;
    src.height = demoSheet.height;
    const ctx = src.getContext('2d');
    if (ctx) {
      ctx.drawImage(demoSheet, 0, 0);
    }
    setQuad(defaultQuadForSize(src.width, src.height));
  }, [mode, selectedTemplateId, hasSource]);

  const handleFileChange = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    stopCamera();
    setCameraError(null);

    const src = sourceCanvasRef.current;
    if (!src) return;

    // createImageBitmap 또는 기본 시트 폴백 (jsdom 호환)
    if (typeof createImageBitmap === 'function') {
      try {
        const bmp = await createImageBitmap(file);
        src.width = bmp.width || A4_SHEET_WIDTH;
        src.height = bmp.height || A4_SHEET_HEIGHT;
        const ctx = src.getContext('2d');
        ctx?.drawImage(bmp, 0, 0);
      } catch {
        const fallback = buildPrintableSheetCanvas(selectedTemplateId);
        src.width = fallback.width;
        src.height = fallback.height;
        src.getContext('2d')?.drawImage(fallback, 0, 0);
      }
    } else {
      const fallback = buildPrintableSheetCanvas(selectedTemplateId);
      src.width = fallback.width;
      src.height = fallback.height;
      src.getContext('2d')?.drawImage(fallback, 0, 0);
    }

    const initialQ = defaultQuadForSize(src.width, src.height);
    setQuad(initialQ);
    setHasSource(true);
    await runScan(false, initialQ);
  };

  const handleStartCamera = async () => {
    setCameraError(null);
    const md = navigator.mediaDevices;
    if (!md || typeof md.getUserMedia !== 'function') {
      setCameraError('카메라를 사용할 수 없어요. 사진 파일 업로드를 이용해 주세요.');
      return;
    }
    try {
      const stream = await md.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      streamRef.current = stream;
      setCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play?.();
      }
    } catch {
      setCameraError('카메라 권한이 거부되었거나 기기에 카메라가 없어요. 사진 업로드를 사용해 주세요.');
    }
  };

  const handleCaptureCamera = async () => {
    const video = videoRef.current;
    const src = sourceCanvasRef.current;
    if (!video || !src) return;
    const w = video.videoWidth || A4_SHEET_WIDTH;
    const h = video.videoHeight || A4_SHEET_HEIGHT;
    src.width = w;
    src.height = h;
    const ctx = src.getContext('2d');
    ctx?.drawImage(video, 0, 0, w, h);
    stopCamera();
    const initialQ = defaultQuadForSize(w, h);
    setQuad(initialQ);
    setHasSource(true);
    await runScan(false, initialQ);
  };

  const handleCornerPointerMove = (ev: React.PointerEvent<HTMLDivElement>) => {
    if (draggingCorner === null) return;
    const box = quadBoxRef.current;
    const src = sourceCanvasRef.current;
    if (!box || !src) return;
    const rect = box.getBoundingClientRect();
    const bw = rect.width || src.width || A4_SHEET_WIDTH;
    const bh = rect.height || src.height || A4_SHEET_HEIGHT;
    const nx = Math.max(0, Math.min(1, (ev.clientX - rect.left) / bw));
    const ny = Math.max(0, Math.min(1, (ev.clientY - rect.top) / bh));
    const px = Math.round(nx * (src.width || A4_SHEET_WIDTH));
    const py = Math.round(ny * (src.height || A4_SHEET_HEIGHT));
    setQuad((prev) => {
      const next: [Vec2, Vec2, Vec2, Vec2] = [...prev] as [Vec2, Vec2, Vec2, Vec2];
      next[draggingCorner] = { x: px, y: py };
      return next;
    });
  };

  const handleSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      let res = scanResult;
      if (!res || !res.textureCanvas || !res.textureBlob || !res.thumbBlob) {
        const src = sourceCanvasRef.current;
        if (!src) return;
        res = await processScannedCanvas(src, {
          templateId: selectedTemplateId,
          manualQuad: quad,
          brightness,
          saturation,
        });
        setScanResult(res);
        syncResultPreview(res);
      }
      if (!res.textureCanvas || !res.textureBlob || !res.thumbBlob) return;

      const cleanStudent = studentName.trim().slice(0, 12);
      const cleanNickname =
        nickname.trim().slice(0, 16) || currentTemplate.defaultNickname || currentTemplate.nameKo;
      const cleanSpeech = speechBubble.trim().slice(0, 20);

      await onSubmit({
        speciesId: currentTemplate.speciesId,
        templateId: currentTemplate.id,
        nickname: cleanNickname,
        studentName: cleanStudent,
        speechBubble: cleanSpeech || undefined,
        textureCanvas: res.textureCanvas,
        textureBlob: res.textureBlob,
        thumbBlob: res.thumbBlob,
        source: 'scan',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (mode === 'print') {
    return (
      <section className="np-pscan" aria-label="종이 도안 인쇄" data-testid="paper-print-panel">
        <header className="np-pscan-header">
          <button type="button" onClick={onBack} aria-label="돌아가기">
            ← 돌아가기
          </button>

          <div className="np-pscan-templates" role="tablist" aria-label="인쇄 도안 선택">
            {availableTemplates.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                role="tab"
                aria-selected={tpl.id === selectedTemplateId}
                className={tpl.id === selectedTemplateId ? 'active' : ''}
                onClick={() => handleSelectTemplate(tpl)}
              >
                {tpl.emoji} {tpl.nameKo}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="np-pscan-primary"
            onClick={() => void printTemplateSheet(selectedTemplateId, printPreviewRef.current)}
            aria-label="A4 인쇄하기"
          >
            🖨️ A4 인쇄하기
          </button>
        </header>

        <div className="np-pscan-print-body">
          <div className="np-pscan-sheet-stage">
            <canvas
              ref={printPreviewRef}
              width={A4_SHEET_WIDTH}
              height={A4_SHEET_HEIGHT}
              className="np-pscan-sheet-canvas"
              data-testid="print-preview-canvas"
              aria-label={`${currentTemplate.nameKo} A4 인쇄 미리보기`}
            />
          </div>

          <aside className="np-pscan-side" aria-label="인쇄 안내 및 저장">
            <h3 style={{ margin: 0 }}>{currentTemplate.emoji} {currentTemplate.nameKo} 도안</h3>
            <div className="np-pscan-tip">
              <strong>인쇄 안내</strong>
              <p style={{ margin: '6px 0 0' }}>
                A4 용지에 <strong>배율 100%, 여백 없음 권장</strong>으로 인쇄해 주세요.
                네 모서리의 검은 정사각형 마커가 잘리지 않아야 사진 스캔이 정확하게 동작합니다.
              </p>
            </div>
            <button
              type="button"
              className="np-pscan-primary"
              onClick={() => void printTemplateSheet(selectedTemplateId, printPreviewRef.current)}
            >
              🖨️ A4 인쇄하기
            </button>
            <button
              type="button"
              onClick={() => void downloadTemplateSheetPng(selectedTemplateId, printPreviewRef.current)}
              aria-label="이미지 저장"
            >
              💾 이미지 저장
            </button>
          </aside>
        </div>
      </section>
    );
  }

  const srcW = sourceCanvasRef.current?.width || A4_SHEET_WIDTH;
  const srcH = sourceCanvasRef.current?.height || A4_SHEET_HEIGHT;

  return (
    <section className="np-pscan" aria-label="종이 도안 스캔" data-testid="paper-scan-panel">
      <header className="np-pscan-header">
        <button type="button" onClick={onBack} aria-label="돌아가기">
          ← 돌아가기
        </button>

        <div className="np-pscan-templates" role="tablist" aria-label="스캔 도안 선택">
          {availableTemplates.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              role="tab"
              aria-selected={tpl.id === selectedTemplateId}
              className={tpl.id === selectedTemplateId ? 'active' : ''}
              onClick={() => handleSelectTemplate(tpl)}
            >
              {tpl.emoji} {tpl.nameKo}
            </button>
          ))}
        </div>

        <button
          type="button"
          className="np-pscan-primary"
          onClick={() => void handleSubmit()}
          disabled={submitting}
          aria-label={sendLabel.replace(/^[^\s]+\s/, '')}
        >
          {sendLabel}
        </button>
      </header>

      <div className="np-pscan-scan-body">
        <div className="np-pscan-source-card">
          <div className="np-pscan-source-actions">
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                minHeight: 48,
                padding: '0 16px',
                borderRadius: 18,
                background: 'rgba(255,255,255,0.14)',
                border: '1.5px solid rgba(255,255,255,0.22)',
                cursor: 'pointer',
                fontWeight: 700,
              }}
            >
              📁 사진 업로드
              <input
                type="file"
                accept="image/*"
                capture="environment"
                aria-label="사진 업로드"
                onChange={(e) => void handleFileChange(e)}
                style={{ display: 'none' }}
              />
            </label>

            {!cameraActive ? (
              <button type="button" onClick={() => void handleStartCamera()} aria-label="카메라 촬영">
                📷 카메라 촬영
              </button>
            ) : (
              <button
                type="button"
                className="np-pscan-primary"
                onClick={() => void handleCaptureCamera()}
                aria-label="사진 찍기"
              >
                📸 사진 찍기
              </button>
            )}

            <button
              type="button"
              className="np-pscan-primary"
              onClick={() => void runScan(true)}
              disabled={processing}
              aria-label="변환하기"
            >
              ✨ 변환하기
            </button>
          </div>

          {cameraError && (
            <div className="np-pscan-warning" role="alert">
              {cameraError}
            </div>
          )}

          <div
            ref={quadBoxRef}
            className="np-pscan-quad-box"
            data-testid="scan-quad-box"
            onPointerMove={handleCornerPointerMove}
            onPointerUp={() => setDraggingCorner(null)}
            onPointerCancel={() => setDraggingCorner(null)}
          >
            {cameraActive && (
              <video
                ref={videoRef}
                muted
                playsInline
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }}
              />
            )}
            <canvas
              ref={sourceCanvasRef}
              width={A4_SHEET_WIDTH}
              height={A4_SHEET_HEIGHT}
              className="np-pscan-source-canvas"
              data-testid="scan-source-canvas"
            />
            {quad.map((pt, idx) => (
              <button
                key={CORNER_LABELS[idx]}
                type="button"
                className="np-pscan-handle"
                aria-label={`모서리 핸들 ${CORNER_LABELS[idx]}`}
                style={{
                  left: `${Math.max(4, Math.min(96, (pt.x / srcW) * 100))}%`,
                  top: `${Math.max(4, Math.min(96, (pt.y / srcH) * 100))}%`,
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDraggingCorner(idx);
                }}
              >
                {idx + 1}
              </button>
            ))}
          </div>
          <small style={{ color: '#bae6fd' }}>
            네 모서리 번호(1~4) 핸들을 드래그해 도안 테두리에 맞춘 뒤 [✨ 변환하기]를 누르세요.
          </small>
        </div>

        <div className="np-pscan-result-card">
          <strong>변환 결과 미리보기</strong>
          {scanResult && scanResult.warnings.length > 0 && (
            <div className="np-pscan-warning" role="status">
              {scanResult.warnings.join(' / ')}
            </div>
          )}
          <div className="np-pscan-checkerboard">
            <canvas
              ref={resultCanvasRef}
              width={512}
              height={512}
              className="np-pscan-preview-canvas"
              data-testid="scan-result-canvas"
              aria-label="스캔 변환 결과 캔버스"
            />
          </div>
        </div>

        <aside className="np-pscan-side" aria-label="스캔 보정 및 이름 입력">
          <label className="np-pscan-field">
            <span>밝기 보정 ({brightness.toFixed(2)})</span>
            <input
              type="range"
              aria-label="밝기 보정"
              min="0.6"
              max="1.5"
              step="0.05"
              value={brightness}
              onChange={(e) => setBrightness(parseFloat(e.target.value))}
            />
          </label>

          <label className="np-pscan-field">
            <span>채도 보정 ({saturation.toFixed(2)})</span>
            <input
              type="range"
              aria-label="채도 보정"
              min="0.6"
              max="1.8"
              step="0.05"
              value={saturation}
              onChange={(e) => setSaturation(parseFloat(e.target.value))}
            />
          </label>

          <label className="np-pscan-field">
            <span>내 이름</span>
            <input
              type="text"
              aria-label="내 이름"
              placeholder="예: 서연"
              maxLength={12}
              value={studentName}
              onChange={(e) => setStudentName(e.target.value.slice(0, 12))}
            />
          </label>

          <label className="np-pscan-field">
            <span>생물 이름</span>
            <input
              type="text"
              aria-label="생물 이름"
              placeholder={currentTemplate.defaultNickname || currentTemplate.nameKo}
              maxLength={16}
              value={nickname}
              onChange={(e) => setNickname(e.target.value.slice(0, 16))}
            />
          </label>

          <label className="np-pscan-field">
            <span>💬 말풍선 (선택)</span>
            <input
              type="text"
              aria-label="말풍선"
              placeholder="예: 안녕! 같이 놀자!"
              maxLength={20}
              value={speechBubble}
              onChange={(e) => setSpeechBubble(e.target.value.slice(0, 20))}
            />
          </label>

          <button
            type="button"
            className="np-pscan-primary"
            onClick={() => void handleSubmit()}
            disabled={submitting}
          >
            {sendLabel}
          </button>
        </aside>
      </div>
    </section>
  );
}
