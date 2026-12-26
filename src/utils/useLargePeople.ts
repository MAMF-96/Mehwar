import { createContext, useContext } from 'react';
import { Entity } from '../types/schema';

export interface LargePeopleAccess {
  /** People of the large databases, read from the disk */
  search(query: string, max: number, signal?: AbortSignal): Promise<Entity[]>;
  /** Copies a person and the relatives into the workspace. After it, their id works everywhere. */
  bring(id: string): Promise<void>;
}

export const LargePeopleContext = createContext<LargePeopleAccess>({
  search: async () => [],
  bring: async () => {},
});

export const useLargePeople = () => useContext(LargePeopleContext);
