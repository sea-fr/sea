declare module '*.sea' {
  const Component: import('./index').SeaComponent<Record<string, unknown>>;
  export default Component;
}

declare module '*.css' {
  const styles: Record<string, string>;
  export default styles;
}

declare module '*.scss' {
  const styles: Record<string, string>;
  export default styles;
}

declare module '*.sass' {
  const styles: Record<string, string>;
  export default styles;
}

declare module '*.less' {
  const styles: Record<string, string>;
  export default styles;
}

declare module '*.svg' {
  const src: string;
  export default src;
}

declare module '*.png' {
  const src: string;
  export default src;
}

declare module '*.jpg' {
  const src: string;
  export default src;
}

declare module '*.jpeg' {
  const src: string;
  export default src;
}

declare module '*.webp' {
  const src: string;
  export default src;
}

declare module '*.woff2' {
  const src: string;
  export default src;
}
