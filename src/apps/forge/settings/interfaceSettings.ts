export function readInterfaceSetting(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(`forge-interface:${key}`) ?? "null");
  } catch {
    return null;
  }
}

export function writeInterfaceSetting(key: string, value: boolean | number) {
  try {
    localStorage.setItem(`forge-interface:${key}`, JSON.stringify(value));
  } catch {
    // The interface still works when browser storage is unavailable.
  }
}
