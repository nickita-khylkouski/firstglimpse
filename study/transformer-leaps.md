# Transformer and neural-codec review for Firstglimpse

## Verdict

Transformers do not beat everything **under Firstglimpse's actual constraints**. The published wins come from parameters, FLOPs, large training sets, and often generative/perceptual objectives. Firstglimpse has the opposite operating point: a 5.5 KB int8 refiner, less than 100 KB of cached weights, 10–15 ms of browser work, and faithful AV1/AVIF output.

The useful idea is **cheap global context**, not a Transformer port. Keep AV1 as the codec and add global channel/spatial context only where the current dilated CNN is weak. The largest safe gain is likely on the encoder side: optimize the actual decoded seed + AV1 refinement + CNN output for each photo instead of asking a new decoder architecture to rescue a fixed bit allocation.

The current results make that especially important: the CNN improves mean SSIM but wins only 30/50 photos and worsens RGB RMSE from 8.089 to 9.615. A bigger unguarded generative/refinement model is as likely to amplify that regression as to fix it.

## What the literature actually says

| Family | Relevant evidence | Firstglimpse decision |
|---|---|---|
| **SwinIR** | Strong restoration/SR results, but standard SwinIR is 11.9M parameters; even lightweight x4 SR is about 0.9M. The official comparison reports 0.539 s on a 2080 Ti for standard SwinIR on a 256x256 LR input. [Paper](https://arxiv.org/abs/2108.10257), [official repo](https://github.com/JingyunLiang/SwinIR) | **Reject a port.** Even int8 lightweight weights are roughly 9x the entire 100 KB budget, before activations and shader overhead. |
| **Restormer** | Efficient relative to full-resolution self-attention, not efficient relative to a 5.5 KB CNN. The paper's model is about 26.1M parameters and 87.7 GFLOPs in its ablation configuration. [Paper](https://arxiv.org/abs/2111.09881) | **Reject.** Channel-wise attention is worth borrowing; the U-Net/Transformer stack is not. |
| **HAT** | HAT-S is 9.6M parameters / 54.9G multi-adds; HAT is 20.8M / 102.4G for the official x4 SR setup. Its gains combine window attention, channel attention, overlapping cross-attention, and pretraining. [Paper](https://arxiv.org/abs/2205.04437), [official repo](https://github.com/XPixelGroup/HAT) | **Reject the architecture; retain the lesson:** local attention plus global channel statistics is useful. One tiny low-resolution mixer is enough to test that lesson. |
| **NAFNet / simplified channel attention** | NAFNet is evidence against “newer and more attention always wins.” It matches or beats more complex restoration systems with convolution, SimpleGate, and simplified channel attention; its simplifications caused no quality penalty in the paper's ablations. [Paper](https://arxiv.org/abs/2204.04676) | **Best architecture source to steal from.** SCA is global pooled context with tiny weight cost and maps naturally to WebGL2. Do not port the full U-Net. |
| **MambaIR / state-space models** | MambaIR-light is still about 0.91–0.93M parameters and tens to hundreds of GMACs depending on scale. Linear asymptotic scaling does not make it small or fast at Firstglimpse sizes. [Paper](https://arxiv.org/abs/2402.15648), [official repo](https://github.com/csguoh/MambaIR) | **Reject a Mamba decoder.** Sequential scans are a poor WebGL2 fit and there is no weight-budget advantage. A low-res axial/global block tests the same global-context hypothesis more simply. |
| **FlexTok** | One to 256 ordered tokens gives coarse-to-fine, plausible reconstructions, but the decoder is rectified flow. The official example uses 20 denoising steps; released tokenizers have 12–28 decoder layers. The smallest released d12/d12 checkpoint is about 1.37 GB (live Hugging Face header). [Paper](https://arxiv.org/abs/2502.13967), [official repo](https://github.com/apple/ml-flextok), [checkpoint](https://huggingface.co/EPFL-VILAB/flextok_d12_d12_in1k) | **Reject as a browser preview codec.** The compact tokens are purchased with a huge shared generative prior and iterative decode. FID/plausibility is not faithful reconstruction. |
| **VAR / next-scale prediction** | Coarse-to-fine prediction is genuinely relevant to progressive coding, but released VAR models are 310M–2.3B parameters and require a separate VAE; the released VAE checkpoint is about 436 MB. [Paper](https://arxiv.org/abs/2404.02905), [official repo](https://github.com/FoundationVision/VAR) | **Reject the model; keep the coarse-to-fine residual principle.** Firstglimpse already gets that progression from AV1 frames without an AR transformer. |
| **ARPC (ICLR 2026)** | ARPC is the most directly relevant next-scale codec: multi-scale residual VQ, progressive scale selection, and VAR-based entropy modeling. Its official implementation fine-tunes **Infinity-2B** and uses a large captioning/training stack. [Official repo](https://github.com/Joanna-0421/ARPC) | **Reject the 2B decoder.** Borrow multi-scale residual quantization and stage-aware decoding only if a tiny version wins an equal-byte AV1 comparison. |
| **ProGIC (2026)** | Very relevant recent design: progressive RVQ, depthwise-separable convolutions, small attention blocks, and stage-specific feature modulation. But ProGIC-s still has 14.44M parameters and 108.28 GFLOPs. Reported decode is 7.66 ms on A100, 50 ms for 256x256 on a Ryzen 7840HS, and 0.675 s on Snapdragon 870. [Paper](https://arxiv.org/abs/2603.02897) | **Best recent codec blueprint, not a shippable browser model.** RVQ + stage modulation are worth a small experiment; the backbone is still orders of magnitude over budget. |
| **LALIC / linear attention (2025)** | Linear/RWKV attention does not automatically mean real-time: 63.24M parameters, 286.16 GFLOPs, and 150 ms decode on an RTX 4090. [Paper](https://arxiv.org/abs/2502.05741) | **Reject.** “Linear attention” is not a latency or size guarantee. |
| **Learned 300 B–1 KB previews** | At these rates, recognizable general images require a strong shared prior. FlexTok/VAR/ARPC hide that cost in hundreds of MB to billions of parameters. Lightweight progressive codecs such as ProGIC still use millions of parameters. Older learned thumbnail work also targeted much smaller 32x32 images. [Toderici et al.](https://arxiv.org/abs/1511.06085) | A **small residual prior** can help; a general semantic/generative decoder under 100 KB is not a credible plan. Keep a per-photo AV1 fallback. |

## Where ML can produce a real leap

1. **Encoder-side intelligence.** The encoder can spend unlimited offline compute and can inspect the exact decoded result. Learning/searching bit allocation, seed/residual modes, saliency weighting, and refiner bypass costs zero browser milliseconds and zero cached weights.
2. **Bounded residual refinement with global context.** AV1 already supplies prediction, transforms, entropy coding, and a full-frame image. The network only needs to correct systematic errors. Global channel statistics and a little low-resolution spatial mixing address errors a four-layer local CNN cannot represent.
3. **A tiny learned residual/RVQ seed.** At 300 B–1 KB, a learned low-resolution representation may beat an AV1 seed for first paint, especially when its decoder is shared with the 4 KiB refiner. This is an experiment with a hard equal-byte gate, not a reason to adopt a generative foundation model.

## Top three things to make

### 1. FG07 decoder-in-the-loop, saliency-aware encoder

Keep the FG06 runtime and AV1 bitstream. Make the encoder optimize the **complete displayed result**, not standalone AV1 quality.

- Search seed resolution/QP, direct-color versus luma residual, refinement QP, and CNN on/off or bounded strength per photo.
- Add subject/face/text-aware residual bit allocation while retaining the seamless full-frame base.
- Score actual decoded output with whole-image and subject MS-SSIM, RGB RMSE, and seam penalty. Store the chosen mode in existing header bits.
- Only if the search is too slow, train an encoder-side ranker to predict the best candidates. That model never ships to the browser.

**Why first:** highest confidence, no runtime cost, and directly attacks the current 30/50 win rate and RMSE regression. **Ship gate:** improve held-out mean SSIM without worsening RGB RMSE or seam, with unchanged browser latency.

### 2. A tiny global-local refiner, not a Transformer stack

Replace the four-layer dilated CNN only after establishing the encoder baseline.

- Keep local 3x3/depthwise convolutions at display resolution.
- Add NAFNet-style SimpleGate and simplified channel attention.
- Test one or two axial-attention blocks at 1/8 or 1/16 resolution for long-range color/structure correction; do not use full-frame self-attention, a U-Net, Mamba, or an AR decoder.
- Predict a bounded residual and train on actual FG06 AV1 outputs with MS-SSIM + RGB + seam losses. Let the encoder bypass it per photo.
- Budget at most 32–64 KB int8 for the new refiner, leaving headroom under 100 KB.

**Why:** this isolates the one transferable Transformer advantage—global context—without importing its parameters or latency. **Ship gate:** clear held-out SSIM/perceptual gain over the 5.5 KB CNN, no RMSE/seam regression, and total GPU work within 10 ms Chrome / 15 ms WebKit including uploads.

### 3. A 300 B–1 KB RVQ learned seed behind an FG07 flag

This is the high-upside codec experiment, deliberately scoped so it cannot become a foundation-model project.

- Encode a 1/8- or 1/16-resolution latent with a few ordered residual-VQ stages and small static codebooks.
- Decode with the same tiny global-local network as leap 2; use stage-specific scale/bias rather than separate models.
- Keep the existing 4 KiB AV1 refinement and full-resolution AVIF unchanged. Choose AV1 seed versus RVQ seed per photo under the same total-byte budget.
- No diffusion, next-scale transformer, neural entropy model, or per-image overfitting.

**Why:** the first 270 B is where a learned prior has the largest potential visual payoff, and sharing the refiner keeps the system small. **Kill gate:** unless it clearly beats the tuned equal-byte AV1 seed on new held-out photos while meeting the same weight/latency limits, discard it and ship leaps 1–2.

## Explicitly rejected hype

- Porting SwinIR, Restormer, HAT, NAFNet, or MambaIR wholesale and hoping int8 makes them fit.
- FlexTok/VAR/ARPC/diffusion decoding in the browser.
- Full-frame self-attention or raster-scan autoregression inside the 10–15 ms budget.
- Optimizing only SSIM, LPIPS, FID, or “visual quality” while ignoring RGB fidelity and hallucinated detail.
- Replacing hardware/browser AV1 with a new neural codec before a tiny branch beats it at equal bytes on held-out photos.

**Bottom line:** build global context and learned decisions around AV1; do not rebuild AV1 as a Transformer.
