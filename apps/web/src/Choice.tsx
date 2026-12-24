import { useId } from "react";
import { useNetwork } from "./network";
import type { Coin } from "./wallet/networks";

type Props<T extends string> = {
  legend: string;
  options: readonly (readonly [T, string])[];
  chosen: T;
  disabled?: boolean;
  onChoose: (value: T) => void;
};

/** A few choices, all in view, one of them chosen. */
export function Choice<T extends string>({ legend, options, chosen, disabled = false, onChoose }: Props<T>) {
  const name = useId();
  return (
    <fieldset className="choice" disabled={disabled}>
      <legend>{legend}</legend>
      {options.map(([value, text]) => (
        <label key={value}>
          <input
            type="radio"
            name={name}
            value={value}
            checked={chosen === value}
            onChange={() => {
              onChoose(value);
            }}
          />
          {text}
        </label>
      ))}
    </fieldset>
  );
}

type CoinProps = { chosen: Coin; disabled?: boolean; onChoose: (coin: Coin) => void };

/** Which coin, where the pool takes more than one. */
export function CoinChoice({ chosen, disabled = false, onChoose }: CoinProps) {
  const { network } = useNetwork();
  if (network.coins.length < 2) return null;
  return (
    <Choice
      legend="Coin"
      options={network.coins.map(({ tokenId, name }) => [tokenId, name])}
      chosen={chosen.tokenId}
      disabled={disabled}
      onChoose={(tokenId) => {
        const coin = network.coins.find((one) => one.tokenId === tokenId);
        if (coin) onChoose(coin);
      }}
    />
  );
}
