# Project labour schema (site + app contract)

One project document, `projects/{id}`, read by both surfaces. This note is the contract: field names, types, ranges and meaning. If a surface disagrees with this file, that surface is wrong.

The rule in one line: **the stored labour figure is always the Cairo reference, and the project factor is applied on read, never stored discounted.**

## Fields

| Field | Type | Range / values | Meaning |
| --- | --- | --- | --- |
| `meta.location.governorate` | string | one of the 27 governorate names, in Arabic exactly as written in `EGYPT_GOVERNORATES` (e.g. `المنوفية`) | Which governorate the project is in. Empty or absent means no adjustment: factor 1.00. |
| `meta.location.city` | string | free text (e.g. `شبين الكوم`) | City or area inside the governorate. Display only, no arithmetic. |
| `meta.location.compound` | boolean | `true` / `false` | Project sits inside a compound. Adds the compound adjustment. |
| `meta.laborFactor` | number | `0` to `2`, two decimals (e.g. `0.8`, `1`, `1.2`) | The multiplier applied to Cairo reference labour for this project. Absent or null means "derive it from the location". |
| `meta.laborFactorManual` | boolean | `true` / `false` | `true` when the office set the project factor by hand, so a governorate or compound change must not move it. |
| `crew[i].labor` | number | `>= 0` | **Cairo reference labour for this row.** Never a discounted figure. |
| `crew[i].laborManual` | boolean | `true` / `false` | `true` when this row's figure was typed by hand. That row stops following the project factor. |
| `crew[i].laborOverride` | number or null | `>= 0` | The figure the office typed for this row. Only read when `laborManual` is `true`. |
| `item.subDetails[j].subType` | string | `labor` / `material` | A line inside the item's breakdown (الحصر). Only `labor` lines take the factor. |
| `item.subDetails[j].price` | number | `>= 0` | For a `labor` line this is the **Cairo reference**, same rule as `crew[i].labor`. Material lines are not touched. |
| `item.subDetails[j].laborManual` | boolean | `true` / `false` | `true` when that labour line was typed by hand. It stops following the project factor. |
| `item.subDetails[j].laborOverride` | number or null | `>= 0` | The typed figure for that labour line. Only read when `laborManual` is `true`. |

## Derived values

```
projectFactor =
  meta.laborFactor is a number  ->  meta.laborFactor
  otherwise                     ->  suggestedLaborFactor(governorate, compound)

suggestedLaborFactor(governorate, compound):
  governorate empty                        -> 1.00
  governorate in GREATER_CAIRO             -> 1.00   (القاهرة، الجيزة، القليوبية)
  anything else                            -> 0.80
  + compound                               -> add 0.20 of the Cairo rate

  so: القاهرة + compound = 1.20 · المنوفية = 0.80 · المنوفية + compound = 1.00

effectiveLabour(crew row) =
  laborManual === true  ->  laborOverride
  otherwise             ->  round(crew[i].labor * projectFactor, 2)

effectiveLabour(sub line) = the same rule on item.subDetails[j].price
```

Every total that involves labour (item line total, supervision base, crew account, printed reports, WhatsApp report) reads the effective value. Nothing computes `crew[i].labor` directly.

## Where it lives

`preview/app-review.js`: the constants block above `renderInfoTab` (`suggestedLaborFactor()`, `projectLaborFactor()`, `laborOf()` for crew rows, `laborSubPrice()` for الحصر labour lines) (`LABOR_REFERENCE_GOV`, `GREATER_CAIRO`, `LABOR_OUTSIDE_GREATER_CAIRO`, `LABOR_COMPOUND_ADD`, `LABOR_COMPOUND_OUTSIDE_IS_ADDITIVE`), and the functions `suggestedLaborFactor()`, `projectLaborFactor()`, `laborOf()`.

The one open question from the business side (compound outside Greater Cairo = 100% or 96%) is answered by `LABOR_COMPOUND_OUTSIDE_IS_ADDITIVE = true`, meaning the two adjustments add.
