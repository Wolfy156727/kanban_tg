import paramiko

hostname = "195.43.142.246"
username = "root"
password = "UsDc71gP4l" # Using the new password provided by the user

def check_logs():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    try:
        client.connect(hostname, username=username, password=password)
        print("Connected successfully with the new password.")
        
        # Check logs
        stdin, stdout, stderr = client.exec_command("tail -n 50 /root/.pm2/logs/tg-task-error.log")
        print("--- Error Logs ---")
        print(stdout.read().decode('utf-8', errors='replace').encode('ascii', 'ignore').decode('ascii'))
        
        client.close()
    except Exception as e:
        print(f"Failed to connect: {e}")

if __name__ == "__main__":
    check_logs()
