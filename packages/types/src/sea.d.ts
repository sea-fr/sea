declare module '*.sea' {
  const Component: import('./index').SeaComponent<Record<string, unknown>>;
  export default Component;
}
