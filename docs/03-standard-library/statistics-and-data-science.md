# Statistics & Data Science (R-style)

sdev ships an R-inspired data-science library for **classic (v1) and `!#ai` programs**: missing values, vectorized arithmetic, factors, data frames, formula models, three object systems, a grammar of graphics, literate documents and slider apps.

- Browser / IDE / CLI runtime: [`src/lang/builtins/stats.ts`](../../src/lang/builtins/stats.ts)
- Python runtime: the same functions, ported line for line, in [`public/sdev-interpreter.py`](../../public/sdev-interpreter.py)
- Parity gate: `npm run test:stats`. It runs [`scripts/test-stats.sdev`](../../scripts/test-stats.sdev) (85 checks) in both runtimes and requires byte-identical output.
- Example: [`examples/stats/student-heights.sdev`](../../examples/stats/student-heights.sdev)

> **SDEV v2 (Prism) is not supported yet.** The v2 Seed VM only does integer arithmetic (`7 / 2` is `3`), so statistics cannot run there. Write data-science programs in classic or `!#ai` syntax.

Printed numbers always go through `fmt_num(x, digits)`. It rounds the same way in every runtime and prints `NA`, `NaN`, `Inf` and `-Inf`.

---

## 1. Missing values, NaN and Inf

`void` is R's `NA`. Arithmetic involving NA gives NA, and statistics give NA unless you pass `na_rm = yep`.

```sdev
speak(fmt_num(v_add([1, na(), 3], 1)))   // the list [2, NA, 4]
speak(mean_of([1, na(), 3]))              // void (NA)
speak(mean_of([1, na(), 3], yep))         // 2
speak(fmt_num(v_div(1, 0)))               // Inf
speak(fmt_num(v_div(0, 0)))               // NaN
speak(na_omit([1, na(), 2, nan()]))       // [1, 2]
```

| Function | Meaning |
|---|---|
| `na()`, `nan()`, `inf()` | the special values |
| `is_na(x)`, `is_nan(x)`, `is_inf(x)` | tests, element-wise on lists |
| `na_omit(list)` | drop NA and NaN |

## 2. Vectorized arithmetic and recycling

The shorter list is recycled, as in R: `v_add([1, 2, 3, 4], [10, 20])` gives `[11, 22, 13, 24]`.

| Function | Meaning |
|---|---|
| `v_add`, `v_sub`, `v_mul`, `v_div`, `v_pow`, `v_mod` | element-wise arithmetic |
| `v_cmp(a, op, b)` | element-wise `<`, `<=`, `>`, `>=`, `==`, `!=` |
| `v_and`, `v_or` | three-valued logic (NA-aware) |
| `v_math(name, x)` | `sqrt`, `log`, `log10`, `exp`, `abs`, `floor`, `ceiling`, `sin`, `cos`, `tan` |
| `v_round(x, digits)`, `v_map(x, fn)` | rounding and mapping |
| `v_eval("a * 2 + b", vars)` | a whole vector expression at once |
| `rep`, `seq_by`, `cumsum`, `which`, `order_of` | sequences and positions (1-based) |

`+` on lists keeps its sdev meaning (joining lists), so vector maths uses `v_*` or expressions.

## 3. Summary statistics

`mean_of`, `sum_of`, `median`, `variance`, `sd`, `quantile` (R type 7, `p` may be a list) and `cor` all take an optional `na_rm`. `tabulate(x)` counts values.

## 4. Factors, matrices and arrays

```sdev
forge size be factor(["lo", "hi", "lo"], ["lo", "mid", "hi"])
speak(levels(size))        // [lo, mid, hi]
speak(summary(size))       // lo: 2 / mid: 0 / hi: 1

forge m be mat_new([1, 2, 3, 4], 2, 2)    // filled by column: [[1, 3], [2, 4]]
speak(mat_inv(m))
forge cube be array_new(seq_by(1, 24, 1), [2, 3, 4])
speak(array_get(cube, [2, 3, 4]))         // 24
```

Matrix functions: `mat_new`, `mat_mul`, `mat_t`, `mat_inv`, `mat_solve`. Array functions: `array_new`, `array_get`, `array_set`, `array_dim`.

## 5. Data frames and data masking

```sdev
forge df be read_csv_text("name,sex,height\nAna,F,165\nIvan,M,175\nMila,F,NA\n")
speak(df_text(df))
forge tall be df_filter(df, "height > 170 and sex == 'M'")
forge df2 be df_mutate(df, "cm_over_160", "height - 160")
forge stats be df |> df_group_by("sex") |> df_summarise(:: "n": "n()", "avg": "mean(height, yep)" ;;)
```

Inside the expression text, column names are written directly without quotes, as in dplyr. Expressions support `+ - * / ^ %`, comparisons, `and`/`or`/`not`, `ifelse`, `is_na`, `round`, math functions, `n()`, `n_distinct` and aggregates (`mean`, `sum`, `sd`, `var`, `median`, `min`, `max`). A third argument passes outside values, e.g. `df_filter(df, "height > limit", :: "limit": 170 ;;)`. You can also pass a function instead of text: `df_filter(df, (row) -> row.height > 170)`.

Verbs: `data_frame`, `read_csv_text`, `nrow`, `ncol`, `col`, `col_names`, `row_at`, `df_rows`, `df_head`, `df_text`, `df_filter`, `df_select` (`"-col"` drops), `df_mutate`, `df_arrange` (`"-col"` sorts descending), `df_group_by`, `df_ungroup`, `df_summarise`, `with_df` and `df_bind_rows`.

## 6. Formulas and linear models

```sdev
forge fit be lm("dist ~ speed + type + speed:type", cars)
speak(summary(fit))          // coefficients, std. errors, t, p, R², F
speak(predict(fit, new_rows))
speak(coef(fit)["speed"])
```

Formula syntax:

| Syntax | Meaning |
|---|---|
| `+` | add a term |
| `a:b` | interaction |
| `a*b` | `a + b + a:b` |
| `- 1` or `+ 0` | no intercept |
| `.` | every other column |
| `I(x ^ 2)`, `log(x)` | transformed terms |

Text, factor and logical columns become treatment-coded dummy variables (e.g. `sexM`). Rows with missing values are dropped. Also available: `model_matrix`, `formula_terms`, `residuals` and `fitted_values`.

Tests: `t_test(x)` (one sample), `t_test(x, y)` (Welch) and `chisq_test(table)`. Pass the result to `summary()` to print it.

## 7. Packages

`library(name)` lists a built-in package's functions, and `installed_packages()` lists the packages:

| Package | Functions |
|---|---|
| `stats` | means, quantiles, `lm`, tests |
| `survival` | `km_fit` (Kaplan–Meier) |
| `clinical` | t-test, chi-squared, Kaplan–Meier |
| `econometrics` | `lm`, `durbin_watson`, `lag` |
| `spatial` | `haversine_km` |
| `bioinfo` | `gc_content`, `reverse_complement` |
| `graphics` | the grammar of graphics |
| `reports` | `knit`, apps |

These are small starter implementations. **CRAN and Bioconductor packages cannot be installed**; share your own libraries through `@user/lib` instead.

## 8. Object systems: S3, S4 and R6

```sdev
// S3: classes are a "class" key; generics dispatch on it
forge acct be set_class(:: "owner": "Ana", "balance": 120 ;;, "account")
def_method("summary", "account", (a) -> "Account of " + a.owner)
speak(summary(acct))

// S4: typed slots plus a validity check
set_class_def("person", :: "name": "character", "age": "numeric" ;;, (p) -> p.age >= 0)
forge p be new_object("person", :: "name": "Mila", "age": 15 ;;)

// R6: mutable objects; methods get the object first
forge Counter be r6_class("Counter", :: "count": 0 ;;, :: "add": (me, k) -> ::
  me.count be me.count + k
;; ;;)
forge c be r6_new(Counter)
c.add(2)
```

Built-in generics are `summary`, `describe` and `autoplot`. They work on data frames, factors, numbers, `lm` models and tests, and on any class you add with `def_method`. Call your own generics with `use_method(generic, x, ...)`. `class_of`, `inherits` and `validate_object` complete the set.

## 9. Grammar of graphics

```sdev
forge plot be ggplot(cars, aes("speed", "dist", "type"))
  |> geom_point() |> geom_smooth() |> labs("Stopping distance", "Speed", "Distance")
forge svg be gg_render(plot, 640, 400)
```

`aes(x, y, color)` maps columns or expressions to positions and colours, with an automatic legend.

| Function | Draws |
|---|---|
| `geom_point`, `geom_line` | points, lines |
| `geom_col` | bars from y |
| `geom_bar` | counts |
| `geom_histogram(plot, bins)` | histogram |
| `geom_smooth` | linear fit |

`labs` sets the title and axis labels, `facet_wrap(plot, column)` draws one panel per group, and `autoplot(x)` picks a plot for a value. The result is an SVG string: put it in a page with `raw_html(svg)` or in a `knit()` document.

## 10. Literate documents and interactive apps

`knit(markdown)` runs every ```` ```sdev ```` chunk in order. Chunks share state, as in R Markdown. It also evaluates `` `sdev expr` `` inline and returns HTML with the code, its output and any SVG charts. It supports `$math$` and `$$display math$$` (shown as text, not typeset), headings, lists, **bold** and *italics*.

`interactive_app(title, app_slider("n", 1, 10, 1), (n) -> gg_render(...))` builds a standalone HTML page with a slider, or a select via `app_select`. It works by **running the render function for every position in advance**, so the page needs no server. Unlike Shiny, it cannot react to free-form input, and it is limited to 201 positions.

## Limits compared with R

- Not available in SDEV v2 (integer-only VM).
- Column expressions are written inside text (`"age > 30"`). True unquoted non-standard evaluation would need a language change.
- `+` on two lists still joins them; use `v_add` for element-wise addition.
- Linear models use normal equations (fine for classroom-sized data, less robust than R's QR). There is no `glm` yet.
- Charts are static SVG with a fixed theme.
