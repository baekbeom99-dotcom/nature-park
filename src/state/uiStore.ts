import { create } from 'zustand';

export type AppMode = 'observation' | 'gallery';
export type ActiveGameType = 'shark-defense' | 'bubble-pop';

export interface UndoToast {
  message: string;
  expiresAt: number;
}

export interface UiState {
  mode: AppMode;
  hudVisible: boolean;
  feedMode: boolean;
  paletteOpen: boolean;
  moreMenuOpen: boolean;
  clearMenuOpen: boolean;
  gameMenuOpen: boolean;
  activeGame: ActiveGameType | null;
  bgmEnabled: boolean;
  selectedCreatureId: string | null;
  kioskMode: boolean;
  populationTotal: number;
  bySpecies: Record<string, number>;
  undoToast: UndoToast | null;

  setMode(mode: AppMode): void;
  setHudVisible(v: boolean): void;
  setFeedMode(v: boolean): void;
  toggleFeedMode(): void;
  setPaletteOpen(v: boolean): void;
  togglePalette(): void;
  setMoreMenuOpen(v: boolean): void;
  setClearMenuOpen(v: boolean): void;
  setGameMenuOpen(v: boolean): void;
  setActiveGame(game: ActiveGameType | null): void;
  closeAllMenus(): void;
  setBgmEnabled(v: boolean): void;
  toggleBgm(): void;
  selectCreature(id: string | null): void;
  setKioskMode(v: boolean): void;
  setPopulation(total: number, bySpecies: Record<string, number>): void;
  showUndoToast(message: string, durationMs?: number): void;
  clearUndoToast(): void;
}

const BGM_STORAGE_KEY = 'nature-park:bgm-enabled';

export function readBgmFromStorage(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(BGM_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

function persistBgm(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BGM_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

export function readKioskFromLocation(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('kiosk') === '1';
  } catch {
    return false;
  }
}

export const useUiStore = create<UiState>((set) => ({
  mode: 'observation',
  hudVisible: true,
  feedMode: false,
  paletteOpen: false,
  moreMenuOpen: false,
  clearMenuOpen: false,
  gameMenuOpen: false,
  activeGame: null,
  bgmEnabled: readBgmFromStorage(),
  selectedCreatureId: null,
  kioskMode: readKioskFromLocation(),
  populationTotal: 0,
  bySpecies: {},
  undoToast: null,

  setMode: (mode) =>
    set((s) => ({
      mode,
      hudVisible: true,
      paletteOpen: mode === 'gallery' ? false : s.paletteOpen,
      moreMenuOpen: false,
      clearMenuOpen: false,
      gameMenuOpen: false,
      activeGame: mode === 'gallery' ? null : s.activeGame,
      feedMode: mode === 'gallery' ? false : s.feedMode,
      selectedCreatureId: mode === 'gallery' ? null : s.selectedCreatureId,
    })),
  setHudVisible: (hudVisible) => set({ hudVisible }),
  setFeedMode: (feedMode) => set({ feedMode }),
  toggleFeedMode: () => set((s) => ({ feedMode: !s.feedMode })),
  setPaletteOpen: (paletteOpen) =>
    set((s) => ({
      paletteOpen,
      moreMenuOpen: paletteOpen ? false : s.moreMenuOpen,
      clearMenuOpen: paletteOpen ? false : s.clearMenuOpen,
      gameMenuOpen: paletteOpen ? false : s.gameMenuOpen,
    })),
  togglePalette: () =>
    set((s) => ({
      paletteOpen: !s.paletteOpen,
      moreMenuOpen: false,
      clearMenuOpen: false,
      gameMenuOpen: false,
    })),
  setMoreMenuOpen: (moreMenuOpen) =>
    set((s) => ({
      moreMenuOpen,
      clearMenuOpen: moreMenuOpen ? false : s.clearMenuOpen,
      paletteOpen: moreMenuOpen ? false : s.paletteOpen,
      gameMenuOpen: moreMenuOpen ? false : s.gameMenuOpen,
    })),
  setClearMenuOpen: (clearMenuOpen) =>
    set((s) => ({
      clearMenuOpen,
      moreMenuOpen: clearMenuOpen ? false : s.moreMenuOpen,
      paletteOpen: clearMenuOpen ? false : s.paletteOpen,
      gameMenuOpen: clearMenuOpen ? false : s.gameMenuOpen,
    })),
  setGameMenuOpen: (gameMenuOpen) =>
    set((s) => ({
      gameMenuOpen,
      moreMenuOpen: gameMenuOpen ? false : s.moreMenuOpen,
      clearMenuOpen: gameMenuOpen ? false : s.clearMenuOpen,
      paletteOpen: gameMenuOpen ? false : s.paletteOpen,
    })),
  setActiveGame: (activeGame) =>
    set({
      activeGame,
      gameMenuOpen: false,
      moreMenuOpen: false,
      clearMenuOpen: false,
      paletteOpen: false,
      feedMode: false,
      selectedCreatureId: null,
    }),
  closeAllMenus: () =>
    set({ moreMenuOpen: false, clearMenuOpen: false, paletteOpen: false, gameMenuOpen: false }),
  setBgmEnabled: (bgmEnabled) => {
    persistBgm(bgmEnabled);
    set({ bgmEnabled });
  },
  toggleBgm: () =>
    set((s) => {
      const next = !s.bgmEnabled;
      persistBgm(next);
      return { bgmEnabled: next };
    }),
  selectCreature: (selectedCreatureId) => set({ selectedCreatureId }),
  setKioskMode: (kioskMode) => set({ kioskMode, hudVisible: true }),
  setPopulation: (populationTotal, bySpecies) => set({ populationTotal, bySpecies }),
  showUndoToast: (message, durationMs = 5000) =>
    set({ undoToast: { message, expiresAt: Date.now() + durationMs } }),
  clearUndoToast: () => set({ undoToast: null }),
}));
