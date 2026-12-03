"""Type I Leontief model and mutually exclusive output geography."""

from dataclasses import dataclass
from decimal import Decimal

from kendal.contract import TOLERANCE

from .inputs import BANDS, ONE, ZERO, nonnegative, share


def dot(left, right):
    return sum((a * b for a, b in zip(left, right, strict=True)), ZERO)


def vector(values, size):
    if len(values) != size:
        raise ValueError("Wrong sector count")
    return tuple(share(x) for x in values)


def weighted(vector, amount):
    return tuple(amount * x for x in vector)


def inverse(matrix):
    size = len(matrix)
    if not size or any(len(row) != size for row in matrix):
        raise ValueError("A must be square")
    a = [tuple(nonnegative(x) for x in row) for row in matrix]
    rows = [[Decimal(i == j) - a[i][j] for j in range(size)]
            + [Decimal(i == j) for j in range(size)] for i in range(size)]
    for j in range(size):
        pivot = max(range(j, size), key=lambda i: abs(rows[i][j]))
        rows[j], rows[pivot] = rows[pivot], rows[j]
        divisor = rows[j][j]
        if abs(divisor) <= TOLERANCE:
            raise ValueError("Singular or numerically unstable I-A")
        rows[j] = [x / divisor for x in rows[j]]
        for i in range(size):
            if i != j:
                rows[i] = [x - rows[i][j] * y for x, y in zip(rows[i], rows[j], strict=True)]
    result = [row[size:] for row in rows]
    if any(x < ZERO for row in result for x in row):
        raise ValueError("Nonproductive A")
    return result


@dataclass(frozen=True)
class TypeI:
    multiplier: list
    shares: dict
    mixes: dict

    @classmethod
    def from_config(cls, config, multiplier):
        size = len(multiplier)
        kendal, jateng = (vector(config[key], size) for key in ("kendal_share", "jateng_share"))
        if any(k > j for k, j in zip(kendal, jateng, strict=True)):
            raise ValueError("Kendal cannot exceed Jawa Tengah")
        shares = dict(zip(BANDS, (kendal, tuple(j - k for k, j in zip(kendal, jateng, strict=True)),
                                  tuple(ONE - j for j in jateng)), strict=True))
        explicit = config.get("sector_mixes", {})
        mixes = {}
        for key, default in (("capex", 0), ("opex", 1), ("revenue", 1), ("public", 0)):
            if key not in explicit and size != 2:
                raise ValueError("Specify sector mixes for this matrix")
            mix = vector(explicit[key], size) if key in explicit else tuple(
                Decimal(i == default) for i in range(size)
            )
            total = sum(mix, ZERO)
            if abs(total - ONE) > TOLERANCE:
                raise ValueError("Sector mix must sum to one")
            mixes[key] = tuple(x / total for x in mix)
        return cls(multiplier, shares, mixes)

    def allocate(self, values, band):
        return tuple(a * b for a, b in zip(values, self.shares[band], strict=True))

    def impact(self, demands):
        # Each entry gives an activity, its first-round demand and optional fixed direct location.
        size = len(self.multiplier)
        direct = {band: [ZERO] * size for band in BANDS}
        total = [ZERO] * size
        for channel, value, location in demands:
            shock = weighted(self.mixes[channel], value)
            for i, amount in enumerate(shock):
                total[i] += amount
                for band in BANDS:
                    if location is None:
                        direct[band][i] += amount * self.shares[band][i]
                    elif location == band:
                        direct[band][i] += amount
        indirect = tuple(dot(row, total) - first
                         for row, first in zip(self.multiplier, total, strict=True))
        return direct, {band: self.allocate(indirect, band) for band in BANDS}
