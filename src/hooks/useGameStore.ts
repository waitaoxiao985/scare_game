/**
 * Game Store 的 React 绑定
 * ------------------------------------------------------------------
 * 用 useSyncExternalStore 把 store 的细粒度订阅接到组件上：
 * 只有 selector 结果（按 isEqual）变化时组件才重渲染。
 *
 * 典型用法：
 *   const bpm = useGameSelector(selectBpm);              // 整数，只在 BPM 变化时渲染
 *   const battery = useGameSelector(selectBatteryPercentRounded);
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react';
import {
  createDatasetMirror,
  createGameStore,
  createInitialGameState,
  type EqualityFn,
  type GameStore,
  type GameStoreInitialState,
  type GameStoreState,
  type DatasetTarget,
} from '../utils/gameStore';

const GameStoreContext = createContext<GameStore | null>(null);

export interface GameStoreProviderProps {
  store: GameStore;
  children?: React.ReactNode;
}

export const GameStoreProvider: React.FC<GameStoreProviderProps> = ({ store, children }) =>
  React.createElement(GameStoreContext.Provider, { value: store }, children);

/**
 * 每个 CorridorPreview 实例持有独立 store。
 * 配合 App.tsx 的 key={sessionKey}，"重新巡楼" 天然得到全新状态。
 */
export function useCreateGameStore(initial: GameStoreInitialState): GameStore {
  // 只在挂载时创建一次；initial 变化不应重建（否则中途会把引擎状态清空）
  const initialRef = useRef(initial);
  return useMemo(() => createGameStore(initialRef.current), []);
}

export function useGameStore(): GameStore {
  const store = useContext(GameStoreContext);
  if (!store) {
    throw new Error('useGameStore 必须在 <GameStoreProvider> 内使用');
  }
  return store;
}

/**
 * 细粒度订阅。getSnapshot 会缓存上一次结果，
 * 因此 selector 返回新对象时请传入自定义 isEqual（如 shallowEqual / tupleEqual）。
 */
export function useGameSelector<T>(
  selector: (state: GameStoreState) => T,
  isEqual: EqualityFn<T> = Object.is
): T {
  const store = useGameStore();
  const selectorRef = useRef(selector);
  const isEqualRef = useRef(isEqual);
  selectorRef.current = selector;
  isEqualRef.current = isEqual;

  const cacheRef = useRef<{ state: GameStoreState; value: T } | null>(null);

  const getSnapshot = useCallback((): T => {
    const state = store.getState();
    const cached = cacheRef.current;
    if (cached && cached.state === state) return cached.value;

    const next = selectorRef.current(state);
    if (cached && isEqualRef.current(cached.value, next)) {
      // state 变了但显示值没变：复用旧引用，React 不会重渲染
      cacheRef.current = { state, value: cached.value };
      return cached.value;
    }
    cacheRef.current = { state, value: next };
    return next;
  }, [store]);

  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}

/**
 * 非响应式读取：渲染循环 / 事件回调里需要 store 最新值但**不想**触发重渲染时用。
 */
export function useGameStoreRead(): () => GameStoreState {
  const store = useGameStore();
  return useCallback(() => store.getState(), [store]);
}

/**
 * 挂载 dataset 镜像：store 每次变化后按「值变化才写」同步到 document.body.dataset。
 * 三个"心跳"级数值（bpm/电量/暗处）由此不再引起组件渲染。
 */
export function useGameDatasetMirror(
  target?: DatasetTarget,
  depKeys: readonly unknown[] = []
): void {
  const store = useGameStore();
  useEffect(() => {
    const resolvedTarget: DatasetTarget =
      target ?? (typeof document !== 'undefined' ? (document.body.dataset as DatasetTarget) : {});
    const mirror = createDatasetMirror(() => store.getState(), resolvedTarget);
    mirror.sync();
    const unsubscribe = store.subscribe(mirror.sync);
    return () => {
      unsubscribe();
      mirror.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, target, ...depKeys]);
}

/** 供 CorridorPreview 构造初始状态时复用。 */
export { createInitialGameState };
export type { GameStore, GameStoreState };
