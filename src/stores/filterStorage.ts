import { createJSONStorage, type StateStorage } from 'zustand/middleware';

/**
 * Where the monitor filter lives: localStorage, so it outlasts the browser
 * session as legacy's `zmFilter_*` cookies do. A tab still holding a filter
 * from when it was kept in sessionStorage hands it over on the first read.
 * A browser that refuses storage keeps the filter in memory only.
 */
const filterStateStorage: StateStorage = {
  getItem: (name) => {
    try {
      return localStorage.getItem(name) ?? sessionStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    try {
      localStorage.setItem(name, value);
      sessionStorage.removeItem(name);
    } catch {
      // Storage refused or full: the filter still works until the page closes.
    }
  },
  removeItem: (name) => {
    try {
      localStorage.removeItem(name);
      sessionStorage.removeItem(name);
    } catch {
      // Nothing was stored.
    }
  },
};

export const filterStorage = createJSONStorage<unknown>(() => filterStateStorage);
