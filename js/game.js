  coinSpacing() { return clamp(this.speed * 0.17, 3.2, 5.2); }
  placeCoins(lane, s, n, y = 0.85) {
    const sp = this.coinSpacing();
    for (let k = 0; k < n; k++) this.addCoin(lane, s + k * sp, y);
    this.laneTail[lane] = Math.max(this.laneTail[lane], s + (n - 1) * sp + 3.5);
  }
  placeDiagonalCoins(startLane, dir, s, n) {
    const sp = this.coinSpacing();
    let cur = startLane;
    for (let k = 0; k < n; k++) {
      this.addCoin(cur, s + k * sp, 0.85);
      this.laneTail[cur] = Math.max(this.laneTail[cur], s + k * sp + 3.5);
      if (k === 1 || k === 3) {
        const next = cur + dir;
        if (next >= 0 && next <= 2) cur = next;
      }
    }
  }
  placeTrain(lane, s, cars, ramp, v) {
    let start = s;
    if (ramp) { this.addObs('ramp', lane, s, RAMP); start = s + RAMP; }
    const len = cars * CAR;
    this.addObs('train', lane, start, len, { cars, v });
    this.laneTail[lane] = start + len + 3;

    const coinChance = ramp ? 0.52 : 0.36;
    if (Math.random() < coinChance) {
      const sp = this.coinSpacing();
      if (ramp && Math.random() < 0.5) {
        for (let z = s + 1.5; z < start + 1; z += sp) {
          const h = TH * clamp((z - s) / RAMP, 0, 1);
          this.addCoin(lane, z, h + 0.85);
        }
      }
      const roofStart = start + 2.2;
      const roofEnd = start + len - 2.0;
      for (let z = roofStart; z <= roofEnd; z += sp) {
        this.addCoin(lane, z, TH + 0.85);
      }
    }
  }
  placeBarrier(lane, s) {
    this.addObs(Math.random() < 0.5 ? 'low' : 'high', lane, s, 0.3);
    this.laneTail[lane] = Math.max(this.laneTail[lane], s + 3);
  }

  generate() {
    while (this.genS < this.dist + this.spawnDist) {
      this.spawnRow(this.genS);
      this.genS += this.speed * (0.78 + Math.random() * 0.38) + 3.2;
    }
  }

  spawnRow(s) {
    const d = clamp(this.elapsed / 120, 0, 1);
    const tail = this.laneTail;
    const lanes = new Array(3).fill(0).map((_, idx) => idx);
    const free = lanes.filter((i) => tail[i] < s - 0.5);
    if (!free.length) return;

    // Mini 3 Fileiras (bloqueia as 3 faixas com fileira curta, obriga pular por cima)
    if (free.length === 3 && this.elapsed > 3 && Math.random() < 0.22 + d * 0.12) {
      const count = 3 + ((Math.random() * 2) | 0);
      for (let lane = 0; lane < 3; lane++) {
        this.placeCoins(lane, s, count, 0.85);
      }
      return;
    }

    const P = this.safeLane;
    const reach = this.speed * 0.55 + 3.5;
    const cands = free.filter((i) => i === P || (Math.abs(i - P) === 1 && tail[i] < s - reach));
    let safe = P;
    if (cands.length) safe = cands.includes(P) && Math.random() < 0.5 ? P : pick(cands);
    else if (!free.includes(P)) safe = free.at(0);
    this.safeLane = safe;
    this.safeRows.push({ s, lane: safe });
    if (this.safeRows.length > 40) this.safeRows.shift();

    const r = Math.random();
    if (this.elapsed > 1.5 && r < 0.24 + d * 0.14) this.placeBarrier(safe, s);
    else if (this.elapsed > 4 && r < 0.48 + d * 0.16) this.placeCoins(safe, s, 3 + ((Math.random() * 2) | 0));

    for (const i of free) {
      if (i === safe) continue;
      const q = Math.random();
      if (q < 0.12) continue;
      if (q < 0.44) {
        const cars = 1 + ((Math.random() * (1.7 + d * 1.3)) | 0);
        const ramp = cars >= 2 ? Math.random() < 0.55 : Math.random() < 0.3;
        this.placeTrain(i, s, Math.min(3, cars), ramp, 0);
      } else if (q < 0.58 + d * 0.12) {
        const v = 9 + d * 9;
        const T = (s - this.dist) / (this.speed + v);
        const sweep = v * T + 12;
        const ok = this.elapsed > 5 && tail[i] < s - sweep && !this.safeRows.some((r2) => r2.lane === i && r2.s > s - sweep);
        if (ok) this.placeTrain(i, s, 1 + ((Math.random() * 2) | 0), false, v);
        else this.placeCoins(i, s, 4 + ((Math.random() * 3) | 0));
      } else if (q < 0.88) {
        if (Math.random() < 0.35 && free.includes(1)) {
          this.placeDiagonalCoins(i, i === 0 ? 1 : -1, s, 4);
        } else {
          this.placeCoins(i, s, 4 + ((Math.random() * 3) | 0));
        }
      } else {
        this.placeBarrier(i, s);
      }
    }
  }
