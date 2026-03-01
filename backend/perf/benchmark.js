const autocannon = require('autocannon');

async function run() {
  const url = process.argv[2] || 'http://localhost:3001/health';
  console.log(`Benchmarking ${url}...`);

  const result = await autocannon({
    url,
    connections: 10,
    duration: 10
  });

  console.log(`Requests/sec: ${result.requests.average}`);
  console.log(`Latency (p95): ${result.latency.p95} ms`);
  console.log(`Errors: ${result.errors}`);
}

run().catch(console.error);
