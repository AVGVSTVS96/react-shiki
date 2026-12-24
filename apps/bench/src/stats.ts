const resamples = 5000;

export const quantile = (values: number[], q: number) => {
  const sorted = values.toSorted((a, b) => a - b);
  const position = (sorted.length - 1) * q;
  const below = sorted[Math.floor(position)] ?? 0;
  const above = sorted[Math.ceil(position)] ?? 0;

  return below + (above - below) * (position - Math.floor(position));
};

export const median = (values: number[]) => quantile(values, 0.5);

const randomFrom = (seed: number) => {
  let state = seed;

  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) % 2 ** 32;

    return (state < 0 ? state + 2 ** 32 : state) / 2 ** 32;
  };
};

export const changeInterval = (before: number[], after: number[]) => {
  const random = randomFrom(1);

  const resample = (values: number[]) =>
    values.map(() => values[Math.floor(random() * values.length)] ?? 0);

  const changes = Array.from({ length: resamples }, () => {
    const base = median(resample(before));

    return base === 0 ? 0 : (median(resample(after)) / base - 1) * 100;
  });

  return {
    high: quantile(changes, 0.975),
    low: quantile(changes, 0.025),
  };
};
