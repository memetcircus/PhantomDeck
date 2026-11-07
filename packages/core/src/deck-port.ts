import type { Pos } from "./layout/types";

/** The Stream Deck surface the core draws on. The plugin implements it. */
export interface DeckPort {
  /** `image` is a data URI or an SVG string. */
  setImage(pos: Pos, image: string): Promise<void>;
  setTitle(pos: Pos, title: string): Promise<void>;
  showOk(pos: Pos): Promise<void>;
  showAlert(pos: Pos): Promise<void>;
  visiblePositions(): Pos[];
}
