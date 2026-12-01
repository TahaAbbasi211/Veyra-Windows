/// <reference types="vite/client" />
import type { VeyraBridge } from '../preload';

declare global {
  interface Window {
    veyra: VeyraBridge;
  }
}

export {};
