#!/usr/bin/env Rscript
# Run the reference `vote` package over the generated cases and emit results in
# a simple text format, for comparison against the TypeScript engine.
#
#   Rscript tools/difftest/reference.R cases.txt reference.txt
#
# Output, one block per case:
#   RESULT <id>
#   ELECTED <name,name,...>
#   TIES <label,label,...>
#   QUOTA <q1,q2,...>
#   ERROR <message>            (instead of the above, if stv() failed)

args    <- commandArgs(trailingOnly = TRUE)
infile  <- if (length(args) >= 1) args[1] else "tools/difftest/cases.txt"
outfile <- if (length(args) >= 2) args[2] else "tools/difftest/reference.txt"

# The reference package ships in the repo root rather than a user library.
.libPaths(c(normalizePath(file.path(getwd(), "..")), .libPaths()))
suppressMessages(library(vote))

lines <- readLines(infile, warn = FALSE)
out   <- character(0)
i     <- 1
ncase <- 0

while (i <= length(lines)) {
  line <- lines[i]
  if (!startsWith(line, "#CASE")) { i <- i + 1; next }

  hdr     <- strsplit(line, " ", fixed = TRUE)[[1]]
  id      <- as.integer(hdr[2])
  M       <- as.integer(hdr[3])
  N       <- as.integer(hdr[4])
  nseats  <- as.integer(hdr[5])
  ties    <- hdr[6]
  gseats  <- as.integer(hdr[7])
  gmemb   <- hdr[8]

  rows <- lines[(i + 1):(i + N)]
  votes <- do.call(rbind, lapply(rows, function(r) as.numeric(strsplit(r, ",", fixed = TRUE)[[1]])))
  colnames(votes) <- paste0("C", seq_len(M))

  argl <- list(votes = votes, nseats = nseats, ties = ties, quiet = TRUE, verbose = FALSE)
  if (gseats > 0 && gmemb != "-") {
    argl$group.nseats  <- gseats
    argl$group.members <- as.integer(strsplit(gmemb, ",", fixed = TRUE)[[1]])
  }

  res <- tryCatch(suppressWarnings(do.call(stv, argl)), error = function(e) e)

  out <- c(out, sprintf("RESULT %d", id))
  if (inherits(res, "error")) {
    out <- c(out, sprintf("ERROR %s", gsub("[\r\n]+", " ", conditionMessage(res))))
  } else {
    out <- c(out, sprintf("ELECTED %s", paste(as.character(res$elected), collapse = ",")))

    # elect.elim: rows are counts, -1 marks the candidate eliminated that count.
    ee <- res$elect.elim
    elim <- character(0)
    if (!is.null(ee)) {
      for (r in seq_len(nrow(ee))) {
        k <- which(ee[r, ] == -1)
        if (length(k) == 1) elim <- c(elim, colnames(ee)[k])
      }
    }
    out <- c(out, sprintf("ELIM %s", paste(elim, collapse = ",")))

    tl <- res$ties
    out <- c(out, sprintf("TIES %s",
      if (is.null(tl) || length(tl) == 0) "" else paste(as.character(tl), collapse = ",")))

    q <- res$quotas
    out <- c(out, sprintf("QUOTA %s",
      if (is.null(q)) "" else paste(formatC(as.numeric(q), format = "f", digits = 6), collapse = ",")))

    # preferences: rows are counts, columns candidates -> per-count vote totals.
    pf <- res$preferences
    if (!is.null(pf)) {
      rows <- vapply(seq_len(nrow(pf)), function(r)
        paste(formatC(as.numeric(pf[r, ]), format = "f", digits = 6), collapse = ","),
        character(1))
      out <- c(out, sprintf("PREF %s", paste(rows, collapse = "|")))
    } else {
      out <- c(out, "PREF ")
    }
  }

  ncase <- ncase + 1
  i <- i + N + 1
}

writeLines(out, outfile)
cat(sprintf("ran %d cases -> %s\n", ncase, outfile))
