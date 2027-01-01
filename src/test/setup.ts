import "@testing-library/jest-dom/vitest";

// Database tests run without a browser.
Object.defineProperty(globalThis, "scrollTo", {
  writable: true,
  value: () => {},
});

Object.defineProperty(globalThis, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});
