interface StarterFile {
  path: string;
  content: string;
}

export const STARTER_PROJECT_NAME = 'Sparse Attention Manuscript';

export const STARTER_FILES: StarterFile[] = [
  {
    path: 'main.tex',
    content: `\\documentclass[11pt,twocolumn]{article}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath,amssymb,amsthm}
\\usepackage{booktabs}
\\usepackage{graphicx}
\\usepackage{hyperref}

\\title{Adaptive Block-Sparse Attention for Long-Context Academic Reasoning}
\\author{Elena Vance \\quad Marcus Chen \\quad Priya Nair}
\\date{January 2027}

\\begin{document}

\\maketitle

\\begin{abstract}
Long-context transformer inference remains bottlenecked by the quadratic memory footprint of dense self-attention. We introduce Adaptive Block-Sparse Attention (ABSA), a hardware-aligned routing mechanism that dynamically selects salient key-value blocks via low-rank spectral projections. Across multi-document scientific synthesis benchmarks up to 128k tokens, ABSA preserves 99.4\\% of full-attention perplexity while reducing attention FLOPs by $4.2\\times$.
\\end{abstract}

\\input{sections/intro}

\\input{sections/methodology}

\\section{Empirical Evaluation}
\\label{sec:eval}

Table~\\ref{tab:benchmarks} summarizes end-to-end throughput and perplexity across three sequence regimes. Notice how ABSA outperforms static sliding-window baselines \\cite{beltagy2020longformer} while matching dense flash attention \\cite{dao2022flashattention} in downstream accuracy.

\\begin{table}[h]
\\centering
\\caption{Perplexity and latency comparison at 64k context length.}
\\label{tab:benchmarks}
\\begin{tabular}{lccc}
\\toprule
Method & Perplexity & Latency (ms) & Memory (GB) \\\\
\\midrule
Dense Attention & 11.42 & 418 & 38.4 \\\\
Sliding Window & 12.87 & 112 & 9.6 \\\\
ABSA (Ours) & 11.49 & 104 & 10.1 \\\\
\\bottomrule
\\end{tabular}
\\end{table}

\\bibliographystyle{plain}
\\bibliography{refs}

\\end{document}
`,
  },
  {
    path: 'sections/intro.tex',
    content: `\\section{Introduction}
\\label{sec:intro}

Modern scientific workflows increasingly rely on foundation models capable of synthesizing full manuscripts, appendices, and citation graphs simultaneously \\cite{vaswani2017attention}. Yet dense scaled dot-product attention scales quadratically with sequence length $N$, forcing practitioners to trade reasoning horizon for throughput.

Prior approximations generally fall into two categories: fixed geometric patterns such as dilated windows \\cite{beltagy2020longformer}, or heuristic token eviction caches. Both struggle when long-range citations span arbitrary document boundaries.

Our key contributions are:
\\begin{itemize}
\\item A differentiable block-routing scorer requiring less than 1.5\\% parameter overhead.
\\item Exact block-level cache paging compatible with standard GPU tensor cores.
\\item Comprehensive evaluation on theorem proving and multi-paper literature synthesis.
\\end{itemize}
`,
  },
  {
    path: 'sections/methodology.tex',
    content: `\\section{Methodology}
\\label{sec:method}

Given query, key, and value matrices $Q, K, V \\in \\mathbb{R}^{N \\times d}$, we partition the key-value sequence into contiguous blocks of size $B = 64$. For each block $j$, we maintain a lightweight summary vector $\\bar{k}_j = \\frac{1}{B} \\sum_{t \\in \\mathcal{B}_j} k_t$.

\\begin{equation}
\\label{eq:routing}
\\alpha_{i,j} = \\text{softmax}_j \\left( \\frac{q_i^\\top \\bar{k}_j}{\\sqrt{d}} \\right), \\qquad \\mathcal{S}_i = \\text{TopK}(\\alpha_{i,\\cdot}, k_{\\text{blocks}})
\\end{equation}

Following Eq.~\\eqref{eq:routing}, each query head attends exclusively to the selected block index set $\\mathcal{S}_i$ plus the local causal window, guaranteeing bounded memory complexity $\\mathcal{O}(N \\cdot k_{\\text{blocks}} B)$.

\\begin{theorem}
If the key spectrum within each block exhibits bounded variance $\\sigma_B^2$, the approximation error of block-summary routing decays exponentially with top-$k$ budget $k_{\\text{blocks}}$.
\\end{theorem}

\\begin{proof}
Follows directly from Hoeffding concentration over block inner products and Lipschitz continuity of the softmax operator.
\\end{proof}
`,
  },
  {
    path: 'refs.bib',
    content: `@inproceedings{vaswani2017attention,
  title={Attention is all you need},
  author={Vaswani, Ashish and Shazeer, Noam and Parmar, Niki and Uszkoreit, Jakob and Jones, Llion and Gomez, Aidan N and Kaiser, Lukasz and Polosukhin, Illia},
  booktitle={Advances in Neural Information Processing Systems},
  year={2017}
}

@article{beltagy2020longformer,
  title={Longformer: The long-document transformer},
  author={Beltagy, Iz and Peters, Matthew E and Cohan, Arman},
  journal={arXiv preprint arXiv:2004.05150},
  year={2020}
}

@inproceedings{dao2022flashattention,
  title={FlashAttention: Fast and memory-efficient exact attention with IO-awareness},
  author={Dao, Tri and Fu, Daniel and Ermon, Stefano and Rudra, Atri and R{\'e}, Christopher},
  booktitle={Advances in Neural Information Processing Systems},
  year={2022}
}
`,
  },
];
