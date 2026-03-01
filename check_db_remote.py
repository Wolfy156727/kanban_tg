import paramiko

hostname = "195.43.142.246"
username = "root"
password = "vsigAP5Ns7"

def check_db_connection():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    # 1. Check if PostgreSQL is running
    print("--- Checking PostgreSQL Status ---")
    stdin, stdout, stderr = client.exec_command("systemctl is-active postgresql")
    print(stdout.read().decode('utf-8').strip())
    
    # 2. Check if tg_task database exists
    print("--- Checking Database 'tg_task' ---")
    stdin, stdout, stderr = client.exec_command("psql -U postgres -lqt | cut -d \| -f 1 | grep -w tg_task")
    print(stdout.read().decode('utf-8').strip())
    
    # 3. Check if tables exist in tg_task database
    print("--- Checking Tables in 'tg_task' ---")
    stdin, stdout, stderr = client.exec_command("PGPASSWORD=tgpass psql -U tguser -d tg_task -c '\dt'")
    print(stdout.read().decode('utf-8').strip())
    
    # 4. Check pm2 logs again with a different command
    print("--- PM2 Full Logs ---")
    stdin, stdout, stderr = client.exec_command("pm2 logs tg-task --lines 50 --no-colors")
    print(stdout.read().decode('utf-8', errors='replace').encode('ascii', 'ignore').decode('ascii'))
    
    client.close()

if __name__ == "__main__":
    check_db_connection()
