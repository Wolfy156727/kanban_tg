import paramiko

hostname = "195.43.142.246"
username = "root"
password = "vsigAP5Ns7"

def re_setup_db():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    commands = [
        "psql -U postgres -c \"CREATE USER tguser WITH PASSWORD 'tgpass';\" || true",
        "psql -U postgres -c \"CREATE DATABASE tg_task;\" || true",
        "psql -U postgres -c \"GRANT ALL PRIVILEGES ON DATABASE tg_task TO tguser;\" || true",
        "pm2 logs tg-task --lines 100 --no-colors",
        "tail -n 100 /root/.pm2/logs/tg-task-error.log",
        "tail -n 100 /root/.pm2/logs/tg-task-out.log"
    ]
    
    for cmd in commands:
        print(f"--- Running: {cmd} ---")
        stdin, stdout, stderr = client.exec_command(cmd)
        print(stdout.read().decode('utf-8', errors='replace').encode('ascii', 'ignore').decode('ascii'))
        print(stderr.read().decode('utf-8', errors='replace').encode('ascii', 'ignore').decode('ascii'))
    
    client.close()

if __name__ == "__main__":
    re_setup_db()
