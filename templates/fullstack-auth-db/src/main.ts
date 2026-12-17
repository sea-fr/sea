import './index.css';
import { hydrate } from '@sea-fr/runtime';
import router, { RouterView } from 'virtual:sea-router';

hydrate(() => RouterView({ router }), '#app');
