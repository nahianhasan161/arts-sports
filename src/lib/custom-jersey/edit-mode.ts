import { create } from "zustand";

/**
 * Staff "Edit page" mode on /custom-jersey. AdminEditBar turns it on (only for
 * staff who may manage custom orders); the design cards and the fabric cards
 * then show a pencil (edit in place) and a + card (add new).
 */
interface EditModeState {
  editing: boolean;
  setEditing: (on: boolean) => void;
}

export const useCustomJerseyEditMode = create<EditModeState>()((set) => ({
  editing: false,
  setEditing: (editing) => set({ editing }),
}));
