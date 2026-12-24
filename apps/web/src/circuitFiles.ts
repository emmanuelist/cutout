// The proving files this site serves (public/circuits). Adding a circuit means adding it here.
export const CIRCUIT_FILES = ["deposit", "ragequit", "transact_1x1", "transact_1x2"].flatMap((circuit) => [
  `/circuits/${circuit}/${circuit}.wasm`,
  `/circuits/${circuit}/groth16_pkey.zkey`,
  `/circuits/${circuit}/groth16_vkey.json`,
]);
