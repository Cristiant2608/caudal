import { init, RematchDispatch, RematchRootState } from '@rematch/core';
import persistPlugin, { getPersistor } from '@rematch/persist';
import loadingPlugin, { ExtraModelsFromLoading } from '@rematch/loading';
import { protectedState } from '../lib/secure-storage';
import { models, RootModel } from '../models';

const persistConfig = {
  key: 'root',
  storage: protectedState,
  // A timeout would allow default settings to replace a still-decrypting profile.
  timeout: 0,
  whitelist: ['configuration', 'quickAccess', 'household', 'currencies', 'firefly'],
};

type FullModel = ExtraModelsFromLoading<RootModel, { type: 'full' }>

export const store = init<RootModel, FullModel>({
  models,
  plugins: [persistPlugin(persistConfig), loadingPlugin({ type: 'full' })],
});

export const persistor = getPersistor();
export type Store = typeof store
export type Persistor = typeof persistor
export type RootDispatch = RematchDispatch<RootModel>
export type RootState = RematchRootState<RootModel, FullModel>
