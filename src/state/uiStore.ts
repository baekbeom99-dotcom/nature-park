import { create } from 'zustand';

export type AppMode = 'observation' | 'gallery';

export interface UndoToast {
  message: string;
  expiresAt: number;
}

export interface UiState {
  mode: AppMode;
  hudVisible: boolean;
  feedMode: boolean;
  paletteOpen: boolean;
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
  selectCreature(id: string | null): void;
  setKioskMode(v: boolean): void;
  setPopulation(total: number, bySpecies: Record<string, number>): void;
  showUndoToast(message: string, durationMs?: number): void;
  clearUndoToast(): void;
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
      feedMode: mode === 'gallery' ? false : s.feedMode,
      selectedCreatureId: mode === 'gallery' ? null : s.selectedCreatureId,
    })),
  setHudVisible: (hudVisible) => set({ hudVisible }),
  setFeedMode: (feedMode) => set({ feedMode }),
  toggleFeedMode: () => set((s) => ({ feedMode: !s.feedMode })),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  togglePalette: () => set((s) => ({ paletteOpen: !s.paletteOpen })),
  selectCreature: (selectedCreatureId) => set({ selectedCreatureId }),
  setKioskMode: (kioskMode) => set({ kioskMode, hudVisible: true }),
  setPopulation: (populationTotal, bySpecies) => set({ populationTotal, bySpecies }),
  showUndoToast: (message, durationMs = 5000) =>
    set({ undoToast: { message, expiresAt: Date.now() + durationMs } }),
  clearUndoToast: () => set({ undoToast: null }),
}));
