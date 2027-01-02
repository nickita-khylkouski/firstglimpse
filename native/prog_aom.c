#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <aom/aom_encoder.h>
#include <aom/aomcx.h>

// Usage: prog_aom <w> <h> <out.bin> <cpu_used> <yuv0> <q0> [<yuv1> <q1> ...]
// Encodes N inter-predicted AV1 frames with per-frame exact QP and optional
// per-stage foveated YUV420 inputs for saliency-progressive delivery (FG07).
int main(int argc, char **argv) {
  if (argc < 7 || ((argc - 5) % 2) != 0) {
    fprintf(stderr, "Usage: %s <w> <h> <out.bin> <cpu> <yuv0> <q0> [<yuv1> <q1> ...]\n", argv[0]);
    return 1;
  }
  int w = atoi(argv[1]), h = atoi(argv[2]);
  const char *out_p = argv[3];
  int cpu = atoi(argv[4]);
  int n = (argc - 5) / 2;

  size_t sz = (size_t)w * h * 3 / 2;
  uint8_t *buf = malloc(sz);
  if (!buf) return 1;

  aom_codec_enc_cfg_t cfg;
  aom_codec_iface_t *iface = aom_codec_av1_cx();
  aom_codec_enc_config_default(iface, &cfg, AOM_USAGE_GOOD_QUALITY);
  cfg.g_w = w;
  cfg.g_h = h;
  cfg.g_timebase.num = 1;
  cfg.g_timebase.den = 30;
  cfg.g_lag_in_frames = 0;
  cfg.g_threads = 4;
  cfg.rc_end_usage = AOM_Q;
  cfg.rc_min_quantizer = atoi(argv[6]);
  cfg.rc_max_quantizer = atoi(argv[6]);
  cfg.kf_mode = AOM_KF_AUTO;
  cfg.kf_min_dist = 9999;
  cfg.kf_max_dist = 9999;

  aom_codec_ctx_t ctx;
  if (aom_codec_enc_init(&ctx, iface, &cfg, 0)) {
    fprintf(stderr, "enc_init failed: %s\n", aom_codec_error_detail(&ctx));
    free(buf);
    return 1;
  }
  aom_codec_control(&ctx, AOME_SET_CPUUSED, cpu);
  aom_codec_control(&ctx, AOME_SET_TUNING, AOM_TUNE_SSIM);
  aom_codec_control(&ctx, AV1E_SET_ENABLE_KEYFRAME_FILTERING, 0);
  aom_codec_control(&ctx, AV1E_SET_ENABLE_GLOBAL_MOTION, 0);
  aom_codec_control(&ctx, AV1E_SET_ENABLE_WARPED_MOTION, 0);

  FILE *fo = fopen(out_p, "wb");
  if (!fo) {
    aom_codec_destroy(&ctx);
    free(buf);
    return 1;
  }

  for (int i = 0; i < n; i++) {
    FILE *fi = fopen(argv[5 + i * 2], "rb");
    if (!fi || fread(buf, 1, sz, fi) != sz) {
      fprintf(stderr, "Failed to read YUV stage %d\n", i);
      if (fi) fclose(fi);
      fclose(fo);
      aom_codec_destroy(&ctx);
      free(buf);
      return 1;
    }
    fclose(fi);

    int q = atoi(argv[6 + i * 2]);
    cfg.rc_min_quantizer = q;
    cfg.rc_max_quantizer = q;
    aom_codec_enc_config_set(&ctx, &cfg);
    aom_codec_control(&ctx, AOME_SET_CQ_LEVEL, q);

    aom_image_t raw;
    aom_img_wrap(&raw, AOM_IMG_FMT_I420, w, h, 1, buf);
    if (aom_codec_encode(&ctx, &raw, i, 1, 0)) {
      fprintf(stderr, "encode stage %d failed: %s\n", i, aom_codec_error_detail(&ctx));
      fclose(fo);
      aom_codec_destroy(&ctx);
      free(buf);
      return 1;
    }
    aom_codec_iter_t it = NULL;
    const aom_codec_cx_pkt_t *p;
    while ((p = aom_codec_get_cx_data(&ctx, &it))) {
      if (p->kind == AOM_CODEC_CX_FRAME_PKT) {
        uint32_t s = (uint32_t)p->data.frame.sz;
        fwrite(&s, 4, 1, fo);
        fwrite(p->data.frame.buf, 1, s, fo);
      }
    }
  }
  fclose(fo);
  aom_codec_destroy(&ctx);
  free(buf);
  return 0;
}
