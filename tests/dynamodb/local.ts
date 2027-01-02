import { spawn, ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { access } from 'node:fs/promises';
import path from 'node:path';
import { DynamoDBClient, ListTablesCommand } from '@aws-sdk/client-dynamodb';

export async function startDynamoLocal() {
  const directory = process.env.DYNAMODB_LOCAL_DIR;
  if (!directory) throw new Error('DYNAMODB_LOCAL_DIR is required and must point to the official DynamoDB Local installation.');
  const jar = path.resolve(directory, 'DynamoDBLocal.jar');
  await access(jar);
  const port = await new Promise<number>((resolve, reject) => {
    const socket = createServer();
    socket.once('error', reject);
    socket.listen(0, '127.0.0.1', () => {
      const address = socket.address();
      if (!address || typeof address === 'string') { socket.close(); reject(new Error('Cannot allocate a local test port')); return; }
      socket.close(error => error ? reject(error) : resolve(address.port));
    });
  });
  const endpoint = `http://127.0.0.1:${port}`;
  const child: ChildProcess = spawn(process.env.DYNAMODB_JAVA || 'java', [
    `-Djava.library.path=${path.resolve(directory, 'DynamoDBLocal_lib')}`,
    '-jar', jar, '-inMemory', '-port', String(port), '-disableTelemetry',
  ], { stdio: 'ignore', cwd: directory });
  const client = new DynamoDBClient({ region: 'us-east-1', endpoint, credentials: { accessKeyId: 'localtest', secretAccessKey: 'localtest' }, maxAttempts: 1 });
  let exited: string | undefined;
  child.once('error', error => { exited = error.message; });
  child.once('exit', code => { exited = `DynamoDB Local exited (${code})`; });
  try {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (exited) throw new Error(exited);
      try { await client.send(new ListTablesCommand({})); return { client, endpoint, close: () => { client.destroy(); child.kill('SIGTERM'); } }; }
      catch { await new Promise(resolve => setTimeout(resolve, 100)); }
    }
    throw new Error('DynamoDB Local did not start');
  } catch (error) { client.destroy(); child.kill('SIGTERM'); throw error; }
}
