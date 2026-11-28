#!/usr/bin/env Rscript
# WP-07 pinned BCRA reference runner. Independently authored caller: it does not
# copy, rewrite or embed any upstream function body or constant table. The
# upstream package is installed from a pinned source archive into a temporary
# library outside the application tree.

args <- commandArgs(trailingOnly = TRUE)
if (length(args) != 4) {
  stop("usage: generate-reference.R <profiles.tsv> <library-dir> <risk-csv> <recoding-csv>")
}
profiles_path <- args[[1]]
library_dir <- args[[2]]
risk_path <- args[[3]]
recoding_path <- args[[4]]

.libPaths(c(library_dir, .libPaths()))
suppressPackageStartupMessages(library(BCRA))

profiles <- read.delim(profiles_path, stringsAsFactors = FALSE, check.names = FALSE)
required <- c("profile_id", "T1", "Race", "N_Biop", "HypPlas", "AgeMen", "Age1st", "N_Rels")
missing_columns <- setdiff(required, names(profiles))
if (length(missing_columns) > 0) {
  stop(sprintf("missing profile columns: %s", paste(missing_columns, collapse = ", ")))
}
if (nrow(profiles) < 25) stop("at least 25 independent profiles are required")

frame_for <- function(row, t2) {
  data.frame(
    ID = row$profile_id,
    T1 = row$T1,
    T2 = t2,
    N_Biop = row$N_Biop,
    HypPlas = row$HypPlas,
    AgeMen = row$AgeMen,
    Age1st = row$Age1st,
    N_Rels = row$N_Rels,
    Race = row$Race,
    stringsAsFactors = FALSE
  )
}

five_t2 <- ifelse(profiles$T1 + 5 <= 90, profiles$T1 + 5, 90)
five <- do.call(rbind, lapply(seq_len(nrow(profiles)), function(i) {
  frame_for(profiles[i, ], five_t2[[i]])
}))
lifetime <- do.call(rbind, lapply(seq_len(nrow(profiles)), function(i) {
  frame_for(profiles[i, ], 90)
}))

risk_five <- absolute.risk(five, Raw_Ind = 1, Avg_White = 0)
risk_lifetime <- absolute.risk(lifetime, Raw_Ind = 1, Avg_White = 0)
rows <- rbind(
  data.frame(
    profile_id = profiles$profile_id, horizon = "five_year", T1 = five$T1, T2 = five$T2,
    raw_percent = risk_five, stringsAsFactors = FALSE
  ),
  data.frame(
    profile_id = profiles$profile_id, horizon = "through_age_90", T1 = lifetime$T1, T2 = lifetime$T2,
    raw_percent = risk_lifetime, stringsAsFactors = FALSE
  )
)
rows$probability <- rows$raw_percent / 100
rows$units <- "probability_0_to_1"
rows$raw_units <- "percentage_points_0_to_100"
rows$reference_version <- as.character(packageVersion("BCRA"))
rows$error_code <- ifelse(is.na(rows$raw_percent), "REFERENCE_ERROR", "OK")
rows <- rows[, c(
  "profile_id", "horizon", "T1", "T2", "raw_percent", "raw_units",
  "probability", "units", "reference_version", "error_code"
)]

checked <- recode.check(lifetime, Raw_Ind = 1)
relative <- relative.risk(lifetime, Raw_Ind = 1)
recoding <- data.frame(
  profile_id = profiles$profile_id,
  T1 = lifetime$T1,
  Race = lifetime$Race,
  Error_Ind = checked$Error_Ind,
  NB_Cat = as.character(checked$NB_Cat),
  AM_Cat = as.character(checked$AM_Cat),
  AF_Cat = as.character(checked$AF_Cat),
  NR_Cat = as.character(checked$NR_Cat),
  R_Hyp = as.character(checked$R_Hyp),
  CharRace = as.character(checked$CharRace),
  RR_Star1 = relative$RR_Star1,
  RR_Star2 = relative$RR_Star2,
  PatternNumber = relative$PatternNumber,
  stringsAsFactors = FALSE
)

write.csv(rows, risk_path, row.names = FALSE, quote = FALSE)
write.csv(recoding, recoding_path, row.names = FALSE, quote = FALSE)
cat(sprintf(
  "profiles=%d risk_rows=%d reference_errors=%d BCRA=%s R=%s\n",
  nrow(profiles), nrow(rows), sum(rows$error_code != "OK"),
  as.character(packageVersion("BCRA")), R.version.string
))
