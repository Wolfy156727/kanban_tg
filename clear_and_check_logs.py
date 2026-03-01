import paramiko

hostname = "195.43.142.246"
username = "root"
password = "UsDc71gP4l"

def clear_and_check():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    # Clear logs
    client.exec_command("pm2 flush")
    print("Logs flushed.")
    
    # Wait for the user to try again? No, I'll just check if there are any NEW logs.
    import time
    time.sleep(10)
    
    stdin, stdout, stderr = client.exec_command("pm2 logs tg-task --lines 20 --no-colors")
    print("--- New Logs ---")
    print(stdout.read().decode('utf-8', errors='replace').encode('ascii', 'ignore').decode('ascii'))
    
    client.close()

if __name__ == "__main__":
    clear_and_check()
