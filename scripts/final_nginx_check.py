import paramiko

hostname = "195.43.142.246"
username = "root"
password = "vsigAP5Ns7"

def final_nginx_check():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    stdin, stdout, stderr = client.exec_command("cat /etc/nginx/sites-available/gq-logistics")
    print(stdout.read().decode('utf-8'))
    
    client.close()

if __name__ == "__main__":
    final_nginx_check()
