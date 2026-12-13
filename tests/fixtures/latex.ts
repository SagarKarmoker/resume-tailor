/** LaTeX fixture covering sections, lists, escapes, comments and a preserved preamble. */
export const RESUME_TEX = String.raw`\documentclass[11pt]{article}
\usepackage[margin=1in]{geometry}
\usepackage{enumitem}
\newcommand{\role}[1]{\textbf{#1}}

\begin{document}

\begin{center}
\textbf{Jane Doe} \\
jane.doe@example.com \textbullet{} +1 555 010 2030
\end{center}

\section{Experience}
\role{Acme Corp} --- Senior Engineer (2021--2024)
\begin{itemize}
  \item Reduced latency by 40\% across 3 services
  \item Led a team of 5 engineers through a billing migration
\end{itemize}

\section{Education}
BSc Computer Science, 2016

\section{Skills}
\begin{itemize}
  \item TypeScript, Node.js, MongoDB
\end{itemize}

\end{document}
`;

/** LaTeX fixture with a construct we refuse to edit (ADR-0009). */
export const RESUME_TEX_WITH_TABLE = String.raw`\documentclass{article}
\begin{document}
\section{Experience}
\begin{tabular}{ll}
2021 & Acme Corp \\
\end{tabular}
\end{document}
`;

export const TEX_BYTES = new TextEncoder().encode(RESUME_TEX);
