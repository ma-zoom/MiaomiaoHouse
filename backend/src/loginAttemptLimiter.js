export class LoginAttemptLimiter {
  constructor({
    maxAttempts = 5,
    windowMinutes = 10,
    lockMinutes = 10,
    maxRecordSize = 1000,
    janitorIntervalMinutes = 10,
    now = () => new Date()
  } = {}) {
    this.maxAttempts = maxAttempts;
    this.windowMs = windowMinutes * 60 * 1000;
    this.lockMs = lockMinutes * 60 * 1000;
    this.maxRecordSize = maxRecordSize;
    this.now = now;
    this.records = new Map();

    // 启动后台定时垃圾回收
    this.janitor = setInterval(() => {
      this.cleanup();
    }, janitorIntervalMinutes * 60 * 1000);

    // 避免在 Node.js 中由于挂载了定时器导致主进程无法退出
    if (this.janitor && typeof this.janitor.unref === "function") {
      this.janitor.unref();
    }
  }

  // 手动销毁限流器（例如在单元测试之后，释放定时器资源）
  destroy() {
    if (this.janitor) {
      clearInterval(this.janitor);
      this.janitor = null;
    }
  }

  cleanup() {
    const currentTime = this.now().getTime();
    for (const [key, record] of this.records.entries()) {
      // 1. 如果已锁，且锁尚未到期，保留记录
      if (record.lockedUntil && record.lockedUntil.getTime() > currentTime) {
        continue;
      }
      
      // 2. 如果还有在时间窗口内的活跃失败尝试，保留记录
      const activeFailures = record.failures.filter((timestamp) => {
        return currentTime - timestamp < this.windowMs;
      });

      if (activeFailures.length > 0) {
        record.failures = activeFailures;
        if (record.lockedUntil && record.lockedUntil.getTime() <= currentTime) {
          record.lockedUntil = null;
        }
        this.records.set(key, record);
      } else {
        // 3. 既没有锁定，又没有活跃的尝试记录，安全删除以释放内存
        this.records.delete(key);
      }
    }
  }

  check(ipAddress) {
    const record = this.getActiveRecord(ipAddress);

    if (record.lockedUntil && record.lockedUntil.getTime() > this.now().getTime()) {
      return this.createLimitedResult(record.lockedUntil);
    }

    return {
      limited: false,
      remainingAttempts: Math.max(0, this.maxAttempts - record.failures.length)
    };
  }

  recordFailure(ipAddress) {
    const key = this.normalizeIp(ipAddress);
    
    // 如果容量超限，采用先进先出 (FIFO) 策略剔除最早的 IP 记录，防止内存 DoS 泄露
    if (this.records.size >= this.maxRecordSize && !this.records.has(key)) {
      const firstKey = this.records.keys().next().value;
      if (firstKey !== undefined) {
        this.records.delete(firstKey);
      }
    }

    const record = this.getActiveRecord(ipAddress);
    const currentTime = this.now();

    record.failures.push(currentTime.getTime());

    if (record.failures.length >= this.maxAttempts) {
      record.lockedUntil = new Date(currentTime.getTime() + this.lockMs);
      return this.createLimitedResult(record.lockedUntil);
    }

    return {
      limited: false,
      remainingAttempts: Math.max(0, this.maxAttempts - record.failures.length)
    };
  }

  recordSuccess(ipAddress) {
    this.records.delete(this.normalizeIp(ipAddress));
  }

  getActiveRecord(ipAddress) {
    const key = this.normalizeIp(ipAddress);
    const currentTime = this.now().getTime();
    const record = this.records.get(key) ?? {
      failures: [],
      lockedUntil: null
    };

    if (record.lockedUntil && record.lockedUntil.getTime() <= currentTime) {
      record.lockedUntil = null;
      record.failures = [];
    }

    record.failures = record.failures.filter((timestamp) => {
      return currentTime - timestamp < this.windowMs;
    });

    this.records.set(key, record);
    return record;
  }

  createLimitedResult(lockedUntil) {
    return {
      limited: true,
      remainingAttempts: 0,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((lockedUntil.getTime() - this.now().getTime()) / 1000)
      ),
      lockedUntil
    };
  }

  normalizeIp(ipAddress) {
    return String(ipAddress || "unknown").replace(/^::ffff:/, "");
  }
}
