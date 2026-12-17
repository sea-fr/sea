export {
  defineSeaElement,
  adaptCustomElement,
  type DefineSeaElementOptions,
  type AdaptCustomElementOptions,
  type SeaCustomElementClass,
} from './web-component';

export {
  createMountAdapter,
  createReactAdapter,
  type MountAdapter,
  type MountAdapterOptions,
  type ReactLikeModule,
  type ReactDomClientLike,
  type ReactRootLike,
} from './adapters';

export {
  createActionAdapter,
  type ActionAdapterHooks,
} from './vanilla';
