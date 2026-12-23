const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class SonarClient {
  constructor({ baseUrl, projectKey, token, fetchImpl = fetch, timeoutMs = 20_000, sleepImpl = sleep } = {}) {
    Object.assign(this, { baseUrl: baseUrl.replace(/\/$/, ""), projectKey, token, fetchImpl, timeoutMs, sleepImpl });
  }
  async request(path, params = {}) {
    const url = new URL(`${this.baseUrl}${path}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const response = await this.fetchImpl(url, { headers: this.token ? { authorization: `Bearer ${this.token}` } : {}, signal: controller.signal });
        if (response.status === 404 && path.includes("qualitygates/project_status")) return null;
        if ((response.status === 429 || response.status >= 500) && attempt < 3) { await this.sleepImpl(500 * 2 ** attempt); continue; }
        if (!response.ok) throw new Error(`Sonar API returned HTTP ${response.status}`);
        return await response.json();
      } catch (error) {
        if (attempt === 3) throw error;
        await this.sleepImpl(500 * 2 ** attempt);
      } finally { clearTimeout(timer); }
    }
    throw new Error("Sonar request failed");
  }
  async listOpenIssues() {
    const result = await this.request("/api/issues/search", { componentKeys: this.projectKey, resolved: "false", ps: "500" });
    return (result.issues || []).filter((issue) => /^patient\/(?!tests\/).+\.js$/.test(issue.component?.split(":").pop() || issue.component || ""));
  }
  pullRequestGate(prNumber) { return this.request("/api/qualitygates/project_status", { projectKey: this.projectKey, pullRequest: String(prNumber) }); }
  mainGate() { return this.request("/api/qualitygates/project_status", { projectKey: this.projectKey }); }
  async pullRequestAnalysis() { return this.request("/api/project_pull_requests/list", { project: this.projectKey }); }
}
