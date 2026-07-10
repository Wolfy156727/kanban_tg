import paramiko

hostname = "195.43.142.246"
username = "root"
password = "vsigAP5Ns7"

def list_dbs():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    stdin, stdout, stderr = client.exec_command("psql -U postgres -c '\l'")
    print(stdout.read().decode('utf-8'))
    
    stdin, stdout, stderr = client.exec_command("pm2 info tg-task")
    print(stdout.read().decode('utf-8').encode('ascii', 'ignore').decode('ascii'))
    
    client.close()

if __name__ == "__main__":
    list_dbs()
