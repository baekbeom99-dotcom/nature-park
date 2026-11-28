# Nature Park — 살아있는 자연 생태 관람 웹앱 종합 설계서

- **작성일**: 2026-11-28
- **설계 지휘**: Gemini 4 Neon (Coordinator)
- **전문 설계 참여**:
  - `engine-architect` (Claude Opus 5.5): 바닷속 렌더링, 시뮬레이션 엔진, 2D 메쉬 변형
  - `studio-vision-lead` (Claude Sonnet 5.5): 관찰/갤러리 UX, 디지털 컬러링, 마커 기반 종이 스캔 파이프라인
  - `ecosystem-strategist` (Gemini 4 Carbon): 핵심 데이터 스키마, 먹이사슬·바이옴 확장, 교실 다중 기기 연동, 테스트 전략

---

## 1. 프로젝트 개요 및 점진적 확장 로드맵

레퍼런스 이미지(밝은 청록 그라데이션, 수면 빛줄기, 다층 산호초·바위 아치, 모래바닥, 자유/무리 유영 물고기, 바닥 꽃게) 감성의 살아있는 자연 공간을 웹앱으로 구축합니다. **1단계는 서버 없이 단일 기기 브라우저에서 즉시 실행**하며, 초기부터 저장소·시뮬레이션·바이옴 계층을 추상화해 점진적으로 기능을 확장합니다.

| 단계 | 목표 | 핵심 구현 범위 |
| :--- | :--- | :--- |
| **Phase 1 (MVP: 바다 + 관찰 모드)** | 레퍼런스 수준의 살아있는 바닷속과 기본 관찰 경험 | • 13레이어 패럴랙스 바닷속 배경(빛줄기, 수면 물결, 흔들리는 수초/말미잘, 기포)<br>• **관찰 모드**: 사전 제작 생물(블루탱, 나비고기, 소형 무리 물고기, 꽃게, 바다거북 등) 선택·생성<br>• 고정 30Hz 시뮬레이션(자유/무리 유영, 바닥 보행), 클릭 먹이 투하·섭취, 개체 간 상호작용 |
| **Phase 2 (갤러리 모드: 디지털 컬러링)** | 웹에서 직접 색칠한 학생 작품을 생물로 띄우기 | • 종별 도안(`outline.png`, 영역 인덱스 `mask.png`, `meta.json`)<br>• Canvas2D 디지털 스튜디오(브러시, 영역 채우기, 지우개, Undo/Redo, 학생 이름 입력)<br>• `SpineMesh` 정점 변형 자동 적용 및 브라우저 `IndexedDB` 영속 저장 |
| **Phase 3 (갤러리 모드: 인쇄 + 종이 스캔)** | 종이 도안 인쇄 → 색칠 → 카메라/스캔 자동 변환 | • A4 인쇄용 도안(4모서리 ArUco 마커 + 도안 ID 코드마커 + 학생 이름란)<br>• Web Worker 클라이언트 비전 파이프라인(마커 검출, Homography 원근 보정, Flat-field 조명 보정, 알파 마스킹)<br>• 인식 실패 시 4점 루페 수동 보정 폴백 UX |
| **Phase 4 (생태계 · 바이옴 · 교실 연동)** | 먹이사슬 생태계, 초원/사막, 다중 기기 실시간 연동 | • 비폭력 교육용 먹이사슬(생산자–초식–육식, 에너지·번식·자동 균형, 학생 작품 보호)<br>• `BiomePlugin` 기반 **초원(Grassland)**, **사막(Desert)** 추가<br>• 교사 대형 화면(`Host Display`) ↔ 학생 태블릿(`Creator Client`) 실시간 제출 연동 |

---

## 2. 전체 시스템 아키텍처

UI 렌더링(React + Zustand)과 60fps 실시간 시뮬레이션·그래픽(순수 TypeScript + PixiJS v8)을 완전히 격리합니다.

```mermaid
flowchart TB
    subgraph UI["React UI Layer (Vite + TypeScript + Zustand)"]
        HUD["최소 HUD & 모드 전환<br/>(관찰 | 갤러리 | 먹이 | 설정)"]
        ObsPalette["관찰 모드 생물 팔레트"]
        GalStudio["갤러리 스튜디오<br/>(디지털 채색 / A4 도안 인쇄 / 스캔 업로더)"]
    end

    subgraph Bridge["WorldBridge & Persistence"]
        CmdQ["CommandQueue (tick 스탬프)<br/>& Throttled EventBus (≤4Hz)"]
        Repo["CreatureRepository 인터페이스<br/>(Phase 1~3: IndexedDB / Phase 4: ClassroomSync)"]
    end

    subgraph Engine["Headless Simulation & PixiJS v8 Renderer"]
        Sim["SimulationWorld (Fixed 30Hz + Seeded PRNG)<br/>Steering · Boids · Walker · Feeding · Interaction · (Phase 4) Ecosystem"]
        Biome["BiomePlugin Registry<br/>(Ocean → Grassland → Desert)"]
        Render["PixiJS v8 RenderSystem (rAF 보간)<br/>13-Layer Scene · SpineMesh · MeshRope · ParticleContainer"]
    end

    subgraph Worker["Web Worker (Client-Side CV)"]
        Scan["scan.worker.ts<br/>ArUco 검출 · Homography · Flat-field · 마스크 추출"]
    end

    UI <--> CmdQ
    GalStudio --> Scan --> Repo
    Repo <--> CmdQ
    CmdQ <--> Sim
    Sim --> Render
    Biome --> Sim
    Biome --> Render
```

### 지휘자(Coordinator) 통합 설계 결정 사항
- **고정 30Hz 시뮬레이션 + rAF 보간**: 크롬북·태블릿 환경에서 CPU 여유를 확보하기 위해 물리/AI는 고정 `dt = 1/30s`(최대 프레임당 5스텝 클램프)로 연산하고, 렌더러는 `prev/curr` 스냅샷을 `α = acc / dt`로 보간해 60/120Hz로 부드럽게 출력합니다.
- **React 리렌더링 0회 원칙**: 생물 좌표·속도는 절대 Zustand에 넣지 않습니다. 선택된 생물의 말풍선 위치 추적은 엔진의 rAF 콜백에서 단일 DOM 노드의 `transform: translate3d()`만 직접 갱신합니다.
- **물고기 변형은 `MeshPlane` 기반 `SpineMesh`**: `MeshRope`는 키가 큰 물고기(나비고기 등)의 단면을 왜곡하므로, 물고기는 `MeshPlane(12~16 × 3~4)`에 각도 누적 진행파를 적용해 길이·두께를 보존합니다. `MeshRope`는 수초·장어 등 가늘고 긴 대상에 한정합니다.
- **먹이 및 개체 상한 통일**: 먹이 1회 투하 시 5~8개 펠릿 생성(쿨다운 `0.35s`, 화면 동시 상한 `45개`, 저사양 `25개`). 생물 기본 상한 `60마리`(저사양 `30`, 하드캡 `120`)이며, 초과 시 가장 오래된 프리셋 무리 개체부터 페이드아웃하고 **학생 작품은 절대 자동 삭제하지 않습니다**.

---

## 3. 바닷속 배경 렌더링 & 시뮬레이션 · 메쉬 애니메이션

### 3.1 다층 바닷속 배경 (논리 해상도 1920×1080, Cover 스케일)
배경 폭은 `2400px`로 제작해 16:9~21:9 와이드 모니터 및 4:3 태블릿을 레터박스 없이 커버합니다. 깊이 좌표 `z ∈ [0, 1]`로 패럴랙스·스케일(`0.55 + 0.45z`)·원근 색감(`lerp(#6aa8d8, #ffffff, z)`)을 통일합니다.

| 레이어 | 구성 요소 | 구현 및 애니메이션 |
| :--- | :--- | :--- |
| **L0** | 물 그라데이션 | 절차적 1×256 텍스처 (`#6FD3F5` → `#1C7FC4`) |
| **L1** | 수면 물결 | 상단 18% 영역 한정 타일링 Sprite + 경량 사인 왜곡 Filter (`filterArea` 제한) |
| **L2** | 빛줄기 (God rays) | 6~8개 사다리꼴 Sprite (`blendMode: 'add'`, alpha `0.08~0.18`), 저주파 사인 명멸 |
| **L3** | 원경 실루엣 | 원경 산호·바위 비트맵 + 실루엣 물고기 3~6마리 (패럴랙스 `0.1`) |
| **L4~L5** | 중경 리프 & 원거리 생물 | 바위 아치 포함 중경 리프(패럴랙스 `0.3`) + 소형 무리 물고기 레이어 |
| **L6** | 모래바닥 | 조개·불가사리 데칼 포함 + 보행 생물용 1D 바닥 높이맵(`groundY(x)`) 제공 |
| **L7~L9** | 근경 리프, 근거리 생물, 플로라 | 좌우 산호 군락(패럴랙스 `0.6`), 대형 물고기·꽃게·먹이, `MeshRope` 흔들리는 수초(물고기 스침 시 스프링 임펄스), `MeshPlane` 말미잘 |
| **L10~L11** | 기포 & 커스틱 | `ParticleContainer`(풀 150개, 산호 틈 버스트+먹이 스플래시), 선택적 커스틱 오버레이 |

- **에셋 전략**: 정적 배경·산호는 SVG 원본을 빌드 타임에 WebP/PNG 아틀라스(1x/2x)로 래스터화하고, 그라데이션·빛줄기·기포·커스틱은 런타임 Canvas로 절차 생성합니다.
- **적응형 품질 제어**: 2초 이동평균 FPS가 `50` 미만이면 단계적으로 하향(커스틱 OFF → 플로라 15Hz → resolution 1 → 기포 50%)하고, `58` 이상이 5초 지속되면 복구합니다. 드로콜 목표는 `≤ 60`입니다.

### 3.2 생물 시뮬레이션 엔진 (`src/engine/sim/`)
- **이동 모드**:
  - `swim-free` (자유 유영): Reynolds Wander + 상태 머신(`Cruise 4~10s → Idle 호버 1~3s → Dart 0.4s`), 수직 속도는 수평의 40% 제한.
  - `swim-school` (무리 유영 Boids): `SpatialHash`(셀 80px), 시야각 270°, 가장 가까운 이웃 7개(Topological), 분리 `1.6` / 정렬 `1.0` / 응집 `0.7`, 가상 리더 추종.
  - `bottom-walk` (바닥 보행 — 꽃게): `groundY(x)` 추종, 경사각 ±15° 클램프, 좌우 옆걸음(`Idle ↔ Scuttle`), 바닥에 가라앉은 먹이 전담 섭취.
  - `vertical-bob` (수직 부유 — 해파리): 1.5s 주기 펄스 추진 + 부력/드래그.
- **먹이 투하·섭취 사이클**: 펠릿은 종단속도 `25px/s`로 흔들리며 낙하해 바닥 정지(15초 후 페이드). 펠릿당 최대 `2마리`만 타겟 배정(`claimedBy`)해 뭉침을 방지하며, 입 위치 도달 시 `0.3s` 덥석 모션과 함께 섭취 이벤트를 발생시킵니다. Phase 1~3에서는 아사가 없습니다.
- **우선순위 기반 상호작용**: `SpatialHash` 1회 쿼리를 공유하며 `Flee(터치 놀람/대형 개체 회피) > Eat/Approach > Territory(말미잘 영역) > School > Wander` 순으로 가속도 예산을 배분합니다.

### 3.3 2D 메쉬 변형 애니메이션 (`SpineMesh`)
- **진행파 + 각도 누적**: 정점 그리드(`u ∈ [0, 1]`, 머리→꼬리)에 `d(u, t) = A(u)·sin(phase − k·u)`를 계산하되(속도 비례 위상 누적 `phase += 2πf·dt`), 머리에서 꼬리로 **각도를 누적**해 스파인 점을 배치함으로써 몸통 신장과 두께 왜곡을 방지합니다.
- **선회 굽힘 & 스쿼시 턴**: 선회 각속도에 비례해 몸통이 C자로 휘며(최대 ±35°), 좌우 방향 전환 시 0.25s 히스테리시스 후 `0.28s` 동안 `scale.x = cos(π·s)` 스쿼시 턴을 수행합니다. 피치 기울기는 ±30°로 제한합니다.
- **학생 그림 자동 대응 (`TextureAnalyzer`)**: 도안에서 온 경우 `meta.json`의 스파인 정보를 최우선 적용하고, 자유/미매핑 PNG는 128px 다운샘플 알파 프로파일로 트림·중심선·꼬리자루를 자동 계산합니다(UI에서 방향 뒤집기 지원). 꽃게 학생 그림은 `6×4 MeshPlane` 하단 행 교대 수직 변위로 종종걸음을 표현합니다.

---

## 4. 관찰 모드 & 갤러리 모드 (디지털 컬러링 + 종이 스캔)

### 4.1 관찰 모드 & 공통 HUD
- **몰입형 최소 HUD**: 5초 무조작 시 투명도 `0.15`로 페이드아웃, 교실 대형 화면용 `?kiosk=1` 파라미터 시 완전 숨김(우하단 1초 롱프레스로 복귀).
- **레이아웃**: 좌상단 모드 전환(`[관찰 | 갤러리]`, 전환 시 월드 `timeScale = 0`), 하단 중앙 독(`먹이 주기 토글`, `생물 팔레트`, `화면 정리`), 우상단(`스크린샷`, `설정`, `전체화면`).
- **생물 클릭 & 화면 정리**: 생물 바운딩 +12px 여유 터치 영역. 클릭 시 말풍선 카드(종/이름, `"○○가 그렸어요"`, 한줄 설명, 먹이 주기, 따라가기 토글) 표시. 화면 정리 시 확인 모달 대신 **5초 Undo 토스트** 제공, 학생 작품은 삭제 대신 `archived`(보관함)로 이동합니다.
- **초기 라인업**: 블루탱(1~2), 나비고기(2), 소형 무리 물고기(15), 꽃게(2), 바다거북(1), 해파리(선택), 흰동가리(선택). 팔레트 탭은 `[물고기 | 무리 | 바닥 | 대형 | 내 그림]`.

### 4.2 갤러리 모드 — 디지털 컬러링 스튜디오
- **도안 에셋 규약 (`TemplateDefinition`)**:
  - `outline.png` (1024×1024 투명 배경 검은 윤곽선)
  - `mask.png` (8bit 인덱스 이미지: R채널 `1..255` 영역 ID, `0` 배경)
  - `meta.json` (도안 ID, 한글명, `speciesId`, `meshRig` 스파인 좌표, 인쇄/마커 레이아웃)
- **Canvas2D 3레이어 채색 엔진**: `paint`(채색) + `outline`(상단 고정) + `mask`(읽기 전용).
  - 브러시(`getCoalescedEvents`, 펜 압력, 소/중/대, 기본 영역 클리핑 `mask > 0`), 마스크 ID 기반 고속 영역 채우기(1024² `< 30ms`, 1px 팽창으로 윤곽선 틈 방지), 지우개, 24색 기본 팔레트+커스텀.
  - **Dirty-Rect 패치 Undo/Redo**(최대 50단계, 메모리 상한 64MB).
  - 학생 이름 입력(1~12자, IME `compositionend` 대응) → 최종 `texture.png` + `thumb.png`를 IndexedDB에 저장 후 즉시 `"바다로 보내기"`.

### 4.3 갤러리 모드 — 종이 도안 인쇄 & 마커 기반 스캔 (팀랩 방식)
- **A4 인쇄 레이아웃 (`@page A4; margin: 0`, 흑백 최적화)**:
  - 4모서리 **ArUco 4×4 (ID 0~3) 마커 18×18mm** (+4mm 흰색 quiet zone) → 안쪽 4코너 × 4마커 = **16개 대응점**으로 강건한 원근 보정.
  - 하단 **ArUco 코드마커 2~3개**로 `templateId` + 체크섬 인코딩(사람용 도안명/ID 병기) + 스캔 영역 밖 학생 이름란.
- **경량 클라이언트 비전 파이프라인 (`scan.worker.ts`)**:
  - 8MB 전체 OpenCV.js 대신 **경량 ArUco 검출(`js-aruco2`) + 자체 DLT/RANSAC Homography & 이중선형 워프**를 Web Worker에서 실행(처리 목표: 데스크톱 `< 1.5s`, 태블릿 `< 3s`).
  - **라이브 가이드**: 촬영 시 5fps 다운스케일(640px) 프레임으로 4마커 안정 검출 시 초록 테두리 + 자동 촬영 옵션.
  - **처리 단계**: EXIF 회전 보정 → 마커/ID 검출 → Homography 원근 워프(1024²) → **Flat-field 조명/화이트밸런스 정규화**(그림자·조도 불균일 제거) → 템플릿 `mask` 적용 및 윤곽선 근처 인페인팅 후 깨끗한 원본 `outline.png` 재합성 → 1px 침식/페더링 매트 정리.
  - **엣지 케이스 및 폴백**: 3마커만 검출 시 4번째 외삽(경고), 흐림(Laplacian variance)·미채색 감지 안내, 자동 실패 시 **수동 4점 루페 드래그 보정 + 도안 수동 선택** 폴백을 항상 제공합니다. 원본 사진은 처리 후 즉시 폐기해 개인정보를 보호합니다.

---

## 5. 핵심 데이터 계약 & 미래 확장 (생태계 · 바이옴 · 교실 연동)

### 5.1 3계층 데이터 분리
1. **`SpeciesDefinition`** (불변 종 카탈로그): `biomeId`, `paletteCategory`, `meshRig`, `locomotion`, `ecology`(영양 단계, `sizeRank`, `dietSpeciesIds`, 에너지/번식/수용한계 `carryingCapacity`, 멸종 방지 하한 `minPopulationFloor`).
2. **`CreatureRecord`** (IndexedDB / 네트워크 영속 DTO): `id`(UUID v4 멱등키), `speciesId`, `templateId`, `studentName`, `source` (`preset | digital | scan | offspring`), `visibility` (`active | archived`), `textureRef` (`builtin | local-blob | remote-url`).
3. **`CreatureInstance`** (엔진 내부 60fps 런타임 상태): 위치·속도·방향·스쿼시 진행도·상태 머신·에너지·스폰 보호 시간.

### 5.2 바이옴 플러그인 (`BiomePlugin`) — 초원 · 사막 확장
`OceanBiome`의 물리·지형·배경을 인터페이스로 추상화해, Phase 4에서 엔진 수정 없이 새 바이옴을 등록합니다.

| 항목 | 바다 (`OceanBiome`, Phase 1) | 초원 (`GrasslandBiome`, Phase 4) | 사막 (`DesertBiome`, Phase 4) |
| :--- | :--- | :--- | :--- |
| **물리** | 중력 `0`, 높은 점성(`0.08`), 해류 | 중력 `480`, 낮은 저항, 봄바람 | 중력 `480`, 사막 열기류 |
| **이동 모드** | `swim-free`, `swim-school`, `bottom-walk`, `vertical-bob` | `ground-walk`, `hop`, `fly-glide` | `ground-walk`, `burrow`, `fly-glide` |
| **메쉬 재사용** | `spine-wave`, `anchored-sway` | `wing-flap`, `walk-bob`, `anchored-sway` | `walk-bob`, `anchored-sway` |

### 5.3 교육용 먹이사슬 생태계 (Phase 4)
- **비폭력(Child-Safe) & 학생 작품 보호**:
  - 학생이 만든 생물(`digital | scan`)은 기본 정책 **`immortal-hide`** 적용 — 포식자가 다가오면 가까운 은신처(`ShelterZone`: 산호 아치, 말미잘, 수풀)로 쏙 숨고 포식자는 우회합니다.
  - 야생 개체 포식은 피나 공격 대신 **술래잡기 → 반짝이는 '퐁(Pop)' 파티클 퇴장 → '냠냠/음표' 아이콘**으로 동화적으로 연출합니다.
- **개체수 균형기 (`PopulationDirector`)**: 수용 한계(`carryingCapacity`) 도달 시 번식을 멈추고, `minPopulationFloor` 미만 시 화면 밖에서 야생 개체가 자연 유입되어 연쇄 멸종을 방지합니다.

### 5.4 저장소 및 교실 다중 기기 실시간 연동
- **Phase 1~3 (`LocalCreatureRepository`)**: IndexedDB를 `creatures`(메타)와 `blobs`(이미지 바이너리) 스토어로 분리, 참조 카운트 기반 `ObjectURL` 해제.
- **Phase 4 (`ClassroomSyncRepository`)**: Hub-and-Spoke 단일 권위 모델. 교사 대형 화면(`Host Display`)만 시뮬레이션을 실행하고, 학생 태블릿(`Creator Client`)은 4자리 방 코드/QR로 접속해 채색·스캔 후 Offline-First `OutboxQueue`를 거쳐 텍스처 Blob 업로드 + 경량 `CREATURE_SUBMITTED` 이벤트(500B)만 WebSocket으로 전송합니다. 호스트는 프레임 스파이크 방지를 위해 프레임당 최대 2마리씩 스태거링 스폰합니다.

---

## 6. 검증 및 테스트 전략

Headless 순수 연산 모듈(`sim-core`, `cv-math`)과 Pixi/DOM 어댑터를 분리해 핵심 로직의 90% 이상을 자동 검증합니다.

1. **단위 테스트 (Vitest)**:
   - 시뮬레이션 경계 불변식(10,000틱 `NaN`/`Infinity` 부재, Boids 수렴), `SpineMesh` 마디 길이 보존(±2% 이내).
   - Phase 3 비전 수학: ±35° 원근·노이즈 합성 마커에 대한 Homography 역산 재투영 오차 `< 1.5px`, Flat-field 균일도.
   - Phase 4 먹이사슬: Headless 36,000틱(가상 10분) 고속 실행(`< 100ms`) 시 전 종 생존 및 학생 작품 생존율 `100%` 단언.
   - `fake-indexeddb` 기반 저장·보관(`archived`)·5초 Undo·고아 Blob 정리.
2. **통합 테스트 (Vitest + Testing Library + Mock Worker)**:
   - `WorldCommand` ↔ `WorldEvent` 브릿지(먹이 쿨다운/상한, 갤러리 전환 정지/재개).
   - 6종 스캔 픽스처(정상·그림자·흐림·마커 가림·백지·회전) Worker 파이프라인 검증.
3. **브라우저 시각 및 성능 검증 (Playwright)**:
   - `window.__NATURE_PARK_DEBUG__.freeze(seed, tick)` 훅 기반 결정론적 스크린샷 회귀 테스트.
   - 60마리 활성 상태 60초 구동 시 프레임 타임 `p95 < 16.7ms`, 모드 20회 반복 전환 후 GPU 텍스처 누수 `0` 확인.
